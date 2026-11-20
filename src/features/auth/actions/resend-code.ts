'use server';

import { createClient } from '@/lib/supabase/server';
import { RateLimitedError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { resendCodeSchema } from '../schemas/verify-email';
import { toAuthFailure } from '../services/auth-errors';
import { enforceEmailRateLimit } from '../services/email-rate-limit';
import { RESEND_DELAY_SECONDS } from '../services/otp';
import { readPendingVerification, writePendingVerification } from '../services/pending-cookie';

/** Résultat : `sent` (nouveau code envoyé) ou `no_pending` (aucune vérification en cours dans ce navigateur). */
export type ResendCodeOutcome =
  { status: 'sent'; retryAfterSeconds: number } | { status: 'no_pending' };

/**
 * Renvoi du code (prompt 10). Le délai de 60 secondes entre deux envois est imposé ICI, par le serveur (l'heure d'envoi
 * est dans le cookie signé) : le compte à rebours du bouton n'est qu'un confort, contourner la page ne contourne rien.
 * S'y ajoutent la limite d'une demande par minute et par adresse e-mail, et une limite par adresse IP.
 *
 * Pour une adresse déjà inscrite ou inconnue, le service d'authentification ne répond ni erreur ni code : la réponse reste
 * la même (aucune révélation de l'existence d'un compte).
 */
export const resendCodeAction = safeAction({
  name: 'auth.resend-code',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.resendCodeByIp,
  schema: resendCodeSchema,
  handler: async (): Promise<ResendCodeOutcome> => {
    const pending = await readPendingVerification();
    if (!pending) return { status: 'no_pending' };

    const elapsedSeconds = Math.floor((Date.now() - pending.sentAt) / 1000);
    if (elapsedSeconds < RESEND_DELAY_SECONDS) {
      throw new RateLimitedError(
        RESEND_DELAY_SECONDS - elapsedSeconds,
        'Renvoi du code demandé avant la fin du délai',
      );
    }
    await enforceEmailRateLimit(RATE_LIMIT_RULES.resendCode, 'auth.resend-code', pending.email);

    const supabase = await createClient();
    const { error } = await supabase.auth.resend({ type: 'signup', email: pending.email });
    if (error) throw toAuthFailure(error);

    await writePendingVerification({ email: pending.email, sentAt: Date.now() });
    return { status: 'sent', retryAfterSeconds: RESEND_DELAY_SECONDS };
  },
});
