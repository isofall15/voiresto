'use server';

import { createClient } from '@/lib/supabase/server';
import { loadIdentity } from '@/lib/security/identity';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { startSessionActivity } from '@/lib/security/session-cookie';
import { verifyEmailSchema } from '../schemas/verify-email';
import { isInvalidCodeError, toAuthFailure } from '../services/auth-errors';
import { enforceEmailRateLimit } from '../services/email-rate-limit';
import { isCodeExpired } from '../services/otp';
import { clearPendingVerification, readPendingVerification } from '../services/pending-cookie';

/**
 * Résultat attendu de la vérification. Ce sont des issues NORMALES (jamais des erreurs techniques) : le navigateur
 * affiche le message qui correspond.
 *  - `verified` : adresse confirmée, session ouverte (cookies posés par le client Supabase serveur) ;
 *  - `invalid_code` : code incorrect ;
 *  - `expired_code` : le code a plus de dix minutes ;
 *  - `no_pending` : aucune vérification en cours dans ce navigateur (cookie absent ou expiré).
 * « Trop d'essais » est une erreur « RATE_LIMITED » avec le délai d'attente.
 */
export type VerifyEmailOutcome =
  | { status: 'verified'; userId: string }
  | { status: 'invalid_code' | 'expired_code' | 'no_pending' };

/**
 * Vérification du code à six chiffres (prompt 10) par `supabase.auth.verifyOtp`, côté serveur. L'adresse à vérifier vient
 * du cookie signé de la vérification en cours, jamais du navigateur.
 *
 * Force brute : cinq essais par adresse e-mail et par dix minutes, quelle que soit l'adresse IP (la sixième tentative est
 * refusée même avec le bon code, jusqu'à la fin de la fenêtre), en plus de la limite large par adresse IP.
 */
export const verifyEmailAction = safeAction({
  name: 'auth.verify-email',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.verifyCodeByIp,
  schema: verifyEmailSchema,
  handler: async ({ input }): Promise<VerifyEmailOutcome> => {
    const pending = await readPendingVerification();
    if (!pending) return { status: 'no_pending' };

    await enforceEmailRateLimit(RATE_LIMIT_RULES.verifyCode, 'auth.verify-email', pending.email);

    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({
      email: pending.email,
      token: input.code,
      type: 'signup',
    });

    if (error) {
      if (!isInvalidCodeError(error)) throw toAuthFailure(error);
      // Le service répond la même erreur pour un mauvais code et pour un code expiré : l'heure d'envoi, connue par le
      // cookie signé, les distingue.
      return {
        status: isCodeExpired(pending.sentAt, Date.now()) ? 'expired_code' : 'invalid_code',
      };
    }
    if (!data.user || !data.session) {
      throw new Error("La vérification n'a ouvert aucune session");
    }

    // La vérification ouvre une session : son suivi d'activité (politique d'expiration) est créé tout de suite, comme à la
    // connexion. Sans lui, la garde refuserait cette session.
    const identity = await loadIdentity(supabase, data.user.id);
    await startSessionActivity(data.user.id, identity.roles);

    await clearPendingVerification();
    return { status: 'verified', userId: data.user.id };
  },
  // Placé après le traitement : TypeScript déduit d'abord le type du résultat, puis le fournit à l'audit.
  audit: {
    action: 'user.email_verified',
    resourceType: 'user',
    resourceId: (_input, result) => (result?.status === 'verified' ? result.userId : undefined),
  },
});
