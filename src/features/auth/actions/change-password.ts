'use server';

import { UnauthenticatedError, ValidationError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { changePasswordSchema } from '../schemas/password-reset';
import { toAuthFailure } from '../services/auth-errors';
import { enforceUserRateLimit } from '../services/email-rate-limit';
import { auditPasswordChangeRefused } from '../services/password-audit';
import { revokeOtherSessions } from '../services/revoke-sessions';
import { verifyCurrentPassword } from '../services/verify-current-password';

/** Mot de passe changé ; toutes les autres sessions du compte sont révoquées, celle-ci reste ouverte. */
export type ChangePasswordOutcome = { status: 'changed'; userId: string };

/**
 * Modification du mot de passe depuis « Mon profil » (prompt 12). Accès : utilisateur connecté (session valable selon la
 * politique d'expiration). Le compte visé est celui de la SESSION : aucun identifiant ni adresse ne vient du navigateur.
 *
 * Étapes :
 *  1. limite PAR COMPTE : cinq essais par quinze minutes (chaque essai contrôle le mot de passe actuel : sans cette limite, une
 *     session volée servirait à le deviner), en plus de la limite générale d'écriture de `safeAction` ;
 *  2. le mot de passe ACTUEL est contrôlé auprès du service d'authentification (client éphémère : la session n'est pas touchée) ;
 *     s'il est faux, l'erreur de champ `currentPassword` est renvoyée et le refus est consigné (`user.password_change_failed`) ;
 *  3. le nouveau mot de passe (mêmes règles qu'à l'inscription, différent de l'ancien) est enregistré ;
 *  4. toutes les AUTRES sessions du compte sont révoquées ; l'événement est écrit dans le journal d'audit
 *     (`user.password_changed`, sans mot de passe ni adresse). Le service d'authentification envoie l'e-mail de notification.
 */
export const changePasswordAction = safeAction({
  name: 'auth.change-password',
  access: { kind: 'user' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: changePasswordSchema,
  handler: async ({ input, auth, requestId }): Promise<ChangePasswordOutcome> => {
    await enforceUserRateLimit(
      RATE_LIMIT_RULES.passwordChange,
      'auth.change-password',
      auth.userId,
    );

    // L'adresse e-mail est celle du compte connecté, lue auprès du service d'authentification.
    const { data, error } = await auth.supabase.auth.getUser();
    const email = data.user?.email;
    if (error || !email) throw new UnauthenticatedError('Adresse du compte introuvable');

    if ((await verifyCurrentPassword(email, input.currentPassword)) === 'invalid') {
      await auditPasswordChangeRefused({ userId: auth.userId, requestId });
      throw new ValidationError({ currentPassword: ['incorrect'] });
    }

    // Mot de passe trop faible ou identique à l'ancien : erreur de champ (`password`).
    const { error: updateError } = await auth.supabase.auth.updateUser({
      password: input.password,
    });
    if (updateError) throw toAuthFailure(updateError);

    await revokeOtherSessions(auth.supabase);
    return { status: 'changed', userId: auth.userId };
  },
  audit: {
    action: 'user.password_changed',
    resourceType: 'user',
    resourceId: (_input, result) => result?.userId,
  },
});
