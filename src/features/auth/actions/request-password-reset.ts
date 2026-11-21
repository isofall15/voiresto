'use server';

import { after } from 'next/server';
import { serverEnv } from '@/lib/env/server';
import { logger } from '@/lib/security/logger';
import { RATE_LIMIT_RULES, type RateLimitRule } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { getRequestContext } from '@/lib/security/services';
import { verifyTurnstileToken } from '@/lib/security/turnstile';
import { createStatelessClient } from '@/lib/supabase/stateless';
import { requestPasswordResetSchema } from '../schemas/password-reset';
import { checkIpRateLimit, enforceEmailRateLimit } from '../services/email-rate-limit';
import { writePendingReset } from '../services/password-reset-cookies';
import { PASSWORD_RESET_CHALLENGE_AFTER } from '../services/password-reset-policy';

/**
 * Issues NORMALES de la demande (jamais des erreurs techniques) :
 *  - `sent` : la demande est enregistrée. Réponse UNIFORME : la même que le compte existe ou non, et la même pour un robot qui a
 *    rempli le champ piège (le navigateur ouvre alors la page de saisie du code) ;
 *  - `challenge_required` : le serveur exige le défi Turnstile (demandes répétées) ; `siteKey` est la clé PUBLIQUE du widget,
 *    transmise ici au moment du défi plutôt que publiée dans le code envoyé à tous ;
 *  - `challenge_failed` : un jeton a été présenté mais il est refusé (faux, expiré, déjà utilisé) : le défi est à refaire.
 * « Trop de tentatives » et « trop tôt » sont des erreurs « RATE_LIMITED » avec le délai d'attente.
 */
export type RequestPasswordResetOutcome =
  { status: 'sent' } | { status: 'challenge_required' | 'challenge_failed'; siteKey: string };

/** Les deux clés Turnstile, si l'environnement les fournit (elles vont ensemble : voir src/lib/env/schema.ts). */
function turnstileConfig(): { siteKey: string; secret: string } | null {
  const { TURNSTILE_SITE_KEY: siteKey, TURNSTILE_SECRET_KEY: secret } = serverEnv;
  return siteKey && secret ? { siteKey, secret } : null;
}

/** Nombre d'envois tentés et pause entre deux : un échec PASSAGER du service (réseau, délai dépassé) ne doit pas perdre le code. */
const SEND_ATTEMPTS = 2;
const SEND_RETRY_PAUSE_MS = 1000;

/**
 * Envoi du code, après la réponse. Aucune erreur n'est jamais montrée à l'utilisateur (la réponse est uniforme, voir ci-dessous) :
 * elles sont journalisées. Une erreur PASSAGÈRE (réponse 5xx, délai dépassé, réseau coupé) est retentée une fois ; un second envoi
 * trop proche (« over_email_send_rate_limit », par exemple quand le premier envoi a abouti malgré la réponse tardive) n'est pas
 * retenté : le code précédent reste valable. Le plafond d'envois du projet, lui, se supervise (`password_reset_email_not_sent`).
 */
async function sendResetCode(email: string, requestId: string): Promise<void> {
  for (let attempt = 1; attempt <= SEND_ATTEMPTS; attempt++) {
    let transient = false;
    try {
      const { error } = await createStatelessClient().auth.resetPasswordForEmail(email);
      if (!error) return;
      transient =
        error.name === 'AuthRetryableFetchError' ||
        (error.status ?? 0) >= 500 ||
        error.status === 0;
      logger.warn('password_reset_email_not_sent', {
        requestId,
        attempt,
        code: error.code,
        status: error.status,
      });
    } catch (cause) {
      transient = true;
      logger.error('password_reset_email_failed', { requestId, attempt, cause });
    }
    if (!transient) return;
    if (attempt < SEND_ATTEMPTS)
      await new Promise((resolve) => setTimeout(resolve, SEND_RETRY_PAUSE_MS));
  }
}

/** Règle du délai minimal : la fenêtre est celle de l'environnement (60 secondes par défaut). */
function intervalRule(): RateLimitRule {
  return {
    ...RATE_LIMIT_RULES.passwordResetInterval,
    windowSeconds: serverEnv.PASSWORD_RESET_MIN_INTERVAL_SECONDS,
  };
}

/**
 * Demande d'un code de réinitialisation du mot de passe (prompt 12) par `supabase.auth.resetPasswordForEmail`. Le code à six
 * chiffres (jamais un lien : choix justifié dans docs/security.md, section 6.3) est envoyé par le modèle d'e-mail « recovery ».
 *
 * ANTI-ÉNUMÉRATION. La réponse est la même que le compte existe ou non, dans son contenu ET dans sa durée : l'appel au service
 * d'authentification, qui n'envoie un e-mail que pour un compte existant (donc plus long), est fait APRÈS la réponse
 * (`after`), et ses erreurs ne sont que journalisées. Le cookie signé de la demande (adresse + heure) est posé dans tous les
 * cas : la page de saisie du code s'ouvre dans tous les cas.
 *
 * PROTECTIONS, dans cet ordre (après le refus cross-site et la limite par adresse IP de `safeAction`) :
 *  1. champ piège (« honeypot ») rempli : réponse uniforme, AUCUN e-mail, événement journalisé ;
 *  2. cinq tentatives par heure et par adresse e-mail, quelle que soit l'adresse IP (la sixième est refusée) ;
 *  3. défi Turnstile à partir de la troisième tentative de l'heure pour cette adresse, ou de la sixième pour cette adresse IP
 *     (tous comptes confondus) ; sans clés Turnstile dans l'environnement, aucun défi n'est exigé et un avertissement est
 *     journalisé hors du poste local ;
 *  4. délai minimal entre deux envois pour une même adresse.
 */
export const requestPasswordResetAction = safeAction({
  name: 'auth.request-password-reset',
  access: { kind: 'public' },
  rateLimit: RATE_LIMIT_RULES.passwordResetByIp,
  schema: requestPasswordResetSchema,
  audit: { action: 'user.password_reset_requested', resourceType: 'user' },
  handler: async ({ input, requestId }): Promise<RequestPasswordResetOutcome> => {
    const context = await getRequestContext();

    // 1. Robot : même réponse qu'une demande normale, mais rien n'est envoyé.
    if (input.website !== undefined && input.website !== '') {
      logger.info('password_reset_honeypot', { requestId, ipHash: context.ipHash });
      await writePendingReset({ email: input.email, sentAt: Date.now() });
      return { status: 'sent' };
    }

    // 2. Cinq tentatives par heure et par adresse e-mail ; le nombre de tentatives restantes décide du défi.
    const attempt = await enforceEmailRateLimit(
      RATE_LIMIT_RULES.passwordReset,
      'auth.request-password-reset',
      input.email,
    );
    const attemptNumber = RATE_LIMIT_RULES.passwordReset.limit - attempt.remaining;
    const ipThreshold = await checkIpRateLimit(
      RATE_LIMIT_RULES.passwordResetChallengeByIp,
      'auth.request-password-reset',
    );

    // 3. Défi après des demandes répétées (pour cette adresse e-mail, ou pour cette adresse IP).
    if (attemptNumber >= PASSWORD_RESET_CHALLENGE_AFTER || !ipThreshold.allowed) {
      const challenge = turnstileConfig();
      if (challenge) {
        if (!input.captchaToken)
          return { status: 'challenge_required', siteKey: challenge.siteKey };
        const verdict = await verifyTurnstileToken({
          token: input.captchaToken,
          secret: challenge.secret,
          remoteIp: context.ip,
        });
        if (verdict.status === 'invalid') {
          return { status: 'challenge_failed', siteKey: challenge.siteKey };
        }
        if (verdict.status === 'unavailable') {
          // Le défi ne se contourne pas par une panne : réponse d'erreur générique (le détail reste dans les journaux).
          throw new Error(`Validation du défi indisponible (${verdict.reason})`);
        }
      } else if (serverEnv.APP_ENV !== 'local') {
        logger.warn('turnstile_not_configured', { requestId, attemptNumber });
      }
    }

    // 4. Délai minimal entre deux envois pour cette adresse.
    await enforceEmailRateLimit(
      intervalRule(),
      'auth.request-password-reset-interval',
      input.email,
    );

    // L'envoi se fait après la réponse : sa durée ne dépend plus de l'existence du compte. Le client est ÉPHÉMÈRE (aucun
    // cookie) : la demande ne touche pas à la session du navigateur.
    const email = input.email;
    after(() => sendResetCode(email, requestId));

    await writePendingReset({ email, sentAt: Date.now() });
    return { status: 'sent' };
  },
});
