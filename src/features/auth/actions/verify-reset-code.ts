'use server';

import { loadIdentity } from '@/lib/security/identity';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { createStatelessClient } from '@/lib/supabase/stateless';
import { resetCodeSchema } from '../schemas/password-reset';
import { isInvalidCodeError, toAuthFailure } from '../services/auth-errors';
import { enforceEmailRateLimit } from '../services/email-rate-limit';
import { isCodeExpired } from '../services/otp';
import {
  clearPendingReset,
  readPendingReset,
  writeVerifiedReset,
} from '../services/password-reset-cookies';

/**
 * Issues NORMALES de la vérification du code (jamais des erreurs techniques) :
 *  - `verified` : code valable, utilisé une fois (le service le consomme). **Aucune session n'est ouverte dans le navigateur** :
 *    les jetons de la session ouverte par le code restent dans le cookie signé « code vérifié » (dix minutes), que seul le choix
 *    du nouveau mot de passe lit ;
 *  - `invalid_code` : code incorrect OU déjà utilisé (le service répond la même chose) ;
 *  - `expired_code` : le code a plus de dix minutes ;
 *  - `no_pending` : aucune demande en cours dans ce navigateur (cookie absent ou expiré) ;
 *  - `suspended` : le code est valable mais le compte est suspendu : la session ouverte par le code est fermée.
 * « Trop d'essais » est une erreur « RATE_LIMITED » avec le délai d'attente.
 */
export type VerifyResetCodeOutcome =
  { status: 'verified' } | { status: 'invalid_code' | 'expired_code' | 'no_pending' | 'suspended' };

/**
 * Vérification du code de réinitialisation (prompt 12) par `supabase.auth.verifyOtp({ type: 'recovery' })`, côté serveur. L'adresse
 * vient du cookie signé de la demande, jamais du navigateur : on ne peut pas viser le code d'une autre adresse.
 *
 * Le client Supabase est ÉPHÉMÈRE (sans cookie) : un cookie de session de Supabase dans le navigateur, sans le suivi d'activité
 * que l'application exige, serait fermé par le proxy dès qu'une page privée est demandée, même par un simple préchargement d'un
 * lien de l'en-tête, avant que le mot de passe soit choisi (constaté en test de parcours, 21/11/2026).
 *
 * Force brute : cinq essais par adresse e-mail et par dix minutes, quelle que soit l'adresse IP (le sixième est refusé même
 * avec le bon code), en plus de la limite large par adresse IP. Le code est à usage unique et vaut dix minutes (réglages du
 * service : `otp_expiry`).
 */
export const verifyResetCodeAction = safeAction({
  name: 'auth.verify-reset-code',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.resetCodeByIp,
  schema: resetCodeSchema,
  handler: async ({ input }): Promise<VerifyResetCodeOutcome> => {
    const pending = await readPendingReset();
    if (!pending) return { status: 'no_pending' };

    await enforceEmailRateLimit(
      RATE_LIMIT_RULES.resetCode,
      'auth.verify-reset-code',
      pending.email,
    );

    const supabase = createStatelessClient();
    const { data, error } = await supabase.auth.verifyOtp({
      email: pending.email,
      token: input.code,
      type: 'recovery',
    });

    if (error) {
      if (!isInvalidCodeError(error)) throw toAuthFailure(error);
      // Le service répond la même erreur pour un mauvais code, un code expiré et un code déjà utilisé : l'heure de la demande,
      // connue par le cookie signé, distingue seulement « expiré ».
      return {
        status: isCodeExpired(pending.sentAt, Date.now()) ? 'expired_code' : 'invalid_code',
      };
    }
    if (!data.user || !data.session) throw new Error("La vérification n'a ouvert aucune session");

    const identity = await loadIdentity(supabase, data.user.id);
    if (!identity.active) {
      // Compte suspendu : la session ouverte par le code est révoquée et la demande est terminée.
      await supabase.auth.signOut({ scope: 'local' });
      await clearPendingReset();
      return { status: 'suspended' };
    }

    await writeVerifiedReset({
      userId: data.user.id,
      verifiedAt: Date.now(),
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    });
    await clearPendingReset();
    return { status: 'verified' };
  },
});
