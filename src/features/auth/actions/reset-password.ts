'use server';

import { loadIdentity } from '@/lib/security/identity';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { startSessionActivity } from '@/lib/security/session-cookie';
import { createClient } from '@/lib/supabase/server';
import { createStatelessClient } from '@/lib/supabase/stateless';
import { newPasswordSchema } from '../schemas/password-reset';
import { toAuthFailure } from '../services/auth-errors';
import { clearVerifiedReset, readVerifiedReset } from '../services/password-reset-cookies';
import { revokeOtherSessions } from '../services/revoke-sessions';

/**
 * Issues NORMALES du choix du nouveau mot de passe :
 *  - `reset` : mot de passe changé, toutes les autres sessions révoquées, session ouverte dans ce navigateur ;
 *  - `no_pending` : aucun code vérifié dans ce navigateur (cookie absent ou périmé après dix minutes, session révoquée ou qui
 *    n'est plus celle du code) : il faut redemander un code ;
 *  - `suspended` : le compte est suspendu : la session du code est fermée.
 * Un mot de passe trop faible ou identique à l'ancien est une erreur « VALIDATION » (champ `password`) : le code reste valable
 * pour un nouvel essai, et aucun cookie de session n'a été posé dans le navigateur.
 */
export type ResetPasswordOutcome =
  { status: 'reset'; userId: string } | { status: 'no_pending' | 'suspended' };

/**
 * Choix du nouveau mot de passe après un code valable (prompt 12). Aucun code n'est redemandé ici : l'autorisation vient du
 * cookie signé « code vérifié » (posé par `verifyResetCodeAction`, dix minutes), qui porte les jetons de la session ouverte par le
 * code. Ils sont rejoués sur un client ÉPHÉMÈRE (sans cookie) et le service vérifie que cette session existe toujours et
 * appartient au compte du cookie. Un utilisateur connecté qui n'a pas ce cookie ne peut donc PAS changer son mot de passe par ici
 * sans connaître l'ancien (voir `changePasswordAction`).
 *
 * Ordre : changement du mot de passe, révocation de toutes les AUTRES sessions du compte, puis ouverture de la session dans ce
 * navigateur (cookies de Supabase et suivi d'activité de la politique d'expiration) ; le cookie « code vérifié » est retiré
 * (usage unique). Le navigateur ne reçoit aucun cookie de session avant la réussite : un échec (mot de passe refusé) ne laisse
 * donc rien qu'une page privée ou le proxy pourrait fermer. L'événement est écrit dans le journal d'audit
 * (`user.password_reset`, sans mot de passe ni adresse). Le service d'authentification envoie lui-même l'e-mail de notification
 * de changement de mot de passe (supabase/config.toml).
 */
export const resetPasswordAction = safeAction({
  name: 'auth.reset-password',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.resetCodeByIp,
  schema: newPasswordSchema,
  handler: async ({ input }): Promise<ResetPasswordOutcome> => {
    const verified = await readVerifiedReset();
    if (!verified) return { status: 'no_pending' };

    // La session du code, rejouée sans cookie : le service la valide (elle existe, n'est pas révoquée) avant tout.
    const supabase = createStatelessClient();
    const { data: restored, error: restoreError } = await supabase.auth.setSession({
      access_token: verified.accessToken,
      refresh_token: verified.refreshToken,
    });
    if (restoreError || !restored.user || restored.user.id !== verified.userId) {
      await clearVerifiedReset();
      return { status: 'no_pending' };
    }

    const identity = await loadIdentity(supabase, verified.userId);
    if (!identity.active) {
      await supabase.auth.signOut({ scope: 'local' });
      await clearVerifiedReset();
      return { status: 'suspended' };
    }

    // Mot de passe trop faible ou identique à l'ancien : erreur de champ, le code vérifié reste valable.
    const { error: updateError } = await supabase.auth.updateUser({ password: input.password });
    if (updateError) throw toAuthFailure(updateError);

    await revokeOtherSessions(supabase);

    // Le mot de passe est changé : le cookie est à usage unique, retiré avant d'ouvrir la session du navigateur.
    await clearVerifiedReset();
    const { data: current } = await supabase.auth.getSession();
    if (!current.session)
      throw new Error('La session de la réinitialisation a disparu après le changement');
    const browser = await createClient();
    const { error: sessionError } = await browser.auth.setSession({
      access_token: current.session.access_token,
      refresh_token: current.session.refresh_token,
    });
    if (sessionError) throw toAuthFailure(sessionError);
    await startSessionActivity(verified.userId, identity.roles);

    return { status: 'reset', userId: verified.userId };
  },
  audit: {
    action: 'user.password_reset',
    resourceType: 'user',
    resourceId: (_input, result) => (result?.status === 'reset' ? result.userId : undefined),
  },
});
