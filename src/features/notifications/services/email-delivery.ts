import 'server-only';
import { z } from 'zod';
import { defaultLocale, isSupportedLocale, type Locale } from '@/i18n/config';
import type { Messages } from '@/i18n/messages';
import { logger } from '@/lib/security/logger';
import type { createAdminClient } from '@/lib/supabase/admin';
import { composeNotificationEmail } from './email-templates';
import type { Mailer } from './smtp-transport';

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Envoi des e-mails en attente (phase 19). La ligne « notifications » du canal « email » est la FILE d'envoi : la base réserve un
 * lot avec un bail (`claim_pending_emails`, SKIP LOCKED : deux exécutions simultanées ne prennent jamais le même message), le serveur
 * compose et envoie, puis consigne le résultat (`mark_email_delivery`). Un échec garde un CODE (jamais le message de l'erreur, qui
 * peut citer l'adresse) et une attente croissante ; au bout de cinq tentatives, ou de trois jours, le message n'est plus envoyé.
 *
 * Garanties : au plus un envoi par message tant que le bail dure ; si le serveur s'arrête entre l'envoi et la consignation, le
 * message est renvoyé à la fin du bail (au moins une fois, jamais perdu). Aucune adresse e-mail, aucun nom n'est journalisé.
 */

const claimedEmailSchema = z.array(
  z.object({
    id: z.uuid(),
    type: z.string(),
    payload: z.unknown(),
    locale: z.string(),
    email: z.string().min(3),
    restaurant_name: z.string().nullable(),
  }),
);

/** Après autant d'échecs de suite, on arrête : le serveur d'envoi est probablement indisponible (le bail rendra les messages plus tard). */
export const MAX_CONSECUTIVE_FAILURES = 3;

export type DeliveryResult = {
  claimed: number;
  sent: number;
  failed: number;
  errorCodes: string[];
  /** Vrai si l'envoi s'est arrêté avant d'avoir tout traité (délai, pannes de suite, nombre de lots). */
  truncated: boolean;
  /** Code d'erreur de l'appel à la base, si la réservation elle-même a échoué. */
  rpcError?: string;
};

export type DeliverOptions = {
  admin: AdminClient;
  mailer: Mailer;
  loadMessages: (locale: Locale) => Promise<Messages>;
  /** Adresse du site (NEXT_PUBLIC_SITE_URL). */
  siteUrl: string;
  batchSize?: number;
  maxBatches?: number;
  /** Heure limite (millisecondes depuis 1970) : on n'ouvre pas de nouveau lot au-delà. */
  deadlineMs?: number;
  now?: () => number;
};

/**
 * Code d'erreur SANS donnée personnelle pour une erreur d'envoi. Les erreurs de la bibliothèque d'envoi portent un `code` (par
 * exemple ECONNECTION, EAUTH, ETIMEDOUT) et parfois un `responseCode` SMTP (550...) ; leur MESSAGE, lui, peut contenir l'adresse du
 * destinataire : il n'est jamais conservé.
 */
export function toDeliveryErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const { code, responseCode } = error as { code?: unknown; responseCode?: unknown };
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(code)) {
      return `smtp_${code.toLowerCase()}`;
    }
    if (typeof responseCode === 'number' && responseCode >= 200 && responseCode <= 599) {
      return `smtp_${responseCode}`;
    }
  }
  return 'send_failed';
}

export async function deliverPendingEmails(options: DeliverOptions): Promise<DeliveryResult> {
  const batchSize = options.batchSize ?? 50;
  const maxBatches = options.maxBatches ?? 10;
  const now = options.now ?? Date.now;
  const deadline = options.deadlineMs ?? Number.POSITIVE_INFINITY;

  const result: DeliveryResult = {
    claimed: 0,
    sent: 0,
    failed: 0,
    errorCodes: [],
    truncated: false,
  };
  const codes = new Set<string>();
  const messagesByLocale = new Map<Locale, Promise<Messages>>();
  const messagesFor = (locale: Locale) => {
    let loaded = messagesByLocale.get(locale);
    if (!loaded) {
      loaded = options.loadMessages(locale);
      messagesByLocale.set(locale, loaded);
    }
    return loaded;
  };

  let consecutiveFailures = 0;

  for (let batch = 0; batch < maxBatches; batch += 1) {
    if (now() >= deadline) {
      result.truncated = true;
      break;
    }

    const claim = await options.admin.rpc('claim_pending_emails', {
      p_batch_size: batchSize,
      p_lease_minutes: 15,
      p_max_attempts: 5,
    });
    if (claim.error) {
      result.rpcError = claim.error.code ?? 'unknown';
      logger.error('notification_email_claim_failed', { sqlState: claim.error.code });
      break;
    }
    const parsed = claimedEmailSchema.safeParse(claim.data);
    if (!parsed.success) {
      result.rpcError = 'invalid_claim';
      logger.error('notification_email_claim_invalid', {});
      break;
    }

    const items = parsed.data;
    result.claimed += items.length;

    for (const item of items) {
      const locale = isSupportedLocale(item.locale) ? item.locale : defaultLocale;
      let errorCode: string | null = null;

      try {
        const composed = composeNotificationEmail({
          type: item.type,
          locale,
          messages: await messagesFor(locale),
          payload: item.payload,
          restaurantName: item.restaurant_name,
          siteUrl: options.siteUrl,
        });
        if (composed === null) {
          errorCode = 'unsupported_message';
        } else {
          await options.mailer.send({
            to: item.email,
            subject: composed.subject,
            text: composed.text,
          });
        }
      } catch (error) {
        errorCode = toDeliveryErrorCode(error);
      }

      const mark = await options.admin.rpc('mark_email_delivery', {
        p_id: item.id,
        p_sent: errorCode === null,
        ...(errorCode === null ? {} : { p_error_code: errorCode }),
      });
      if (mark.error) {
        // Le message est parti (ou a échoué) mais la base ne l'a pas su : le bail le rendra plus tard (au moins une fois).
        logger.error('notification_email_mark_failed', { sqlState: mark.error.code });
      }

      if (errorCode === null) {
        result.sent += 1;
        consecutiveFailures = 0;
      } else {
        result.failed += 1;
        codes.add(errorCode);
        consecutiveFailures += 1;
        logger.warn('notification_email_failed', { code: errorCode });
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          result.truncated = true;
          result.errorCodes = [...codes];
          return result;
        }
      }
    }

    if (items.length < batchSize) {
      result.errorCodes = [...codes];
      return result;
    }
  }

  // Sortie de boucle : délai atteint, nombre de lots atteint ou erreur de la base.
  if (result.rpcError === undefined && result.claimed > 0) result.truncated = true;
  result.errorCodes = [...codes];
  return result;
}
