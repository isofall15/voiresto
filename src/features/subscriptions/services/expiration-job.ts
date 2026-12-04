import 'server-only';
import { z } from 'zod';
import { loadMessages } from '@/i18n/messages';
import { enqueueExpiryReminders } from '@/features/notifications/services/reminders';
import { deliverPendingEmails } from '@/features/notifications/services/email-delivery';
import { getMailer, type Mailer } from '@/features/notifications/services/smtp-transport';
import { revalidateRestaurantPages } from '@/lib/cache/restaurant-pages';
import { clientEnv } from '@/lib/env/client';
import { logger } from '@/lib/security/logger';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Json } from '@/lib/supabase/database.types';
import { expireDueSubscriptions } from './expiration';

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Tâche planifiée « expire-subscriptions » (phase 19, docs/runbooks/cron.md). Quatre étapes indépendantes, chacune protégée : la
 * défaillance de l'une n'empêche jamais les autres de s'exécuter.
 *
 *   1. expiration des abonnements échus (statut, restaurant inactif, visibilité, audit, notification) puis invalidation des pages
 *      publiques des restaurants désactivés ;
 *   2. fin des mises en avant échues et abandon de leurs paiements restés en attente (prompt 22) ; la recherche, elle, lit
 *      déjà les dates et n'attend pas cette tâche ;
 *   3. rappels J-7, J-3 et J-1 (notification dans l'application et e-mail en attente) ;
 *   4. envoi des e-mails en attente (si le SMTP est configuré).
 *
 * Le journal d'exécution (`scheduled_job_runs`) consigne le début, la fin, le nombre de lignes et les CODES d'erreur (jamais de
 * message ni de donnée personnelle). Ce module n'authentifie PAS : l'appelant (route) a déjà vérifié CRON_SECRET.
 */
export const EXPIRATION_JOB_NAME = 'expire-subscriptions';

/** Durée totale visée : sous la durée maximale de la fonction (120 s déclarées sur la route). */
const TIME_BUDGET_MS = 100_000;

/** Mises en avant traitées par exécution (les suivantes, à la prochaine). */
const SPONSORSHIP_BATCH = 500;
const sponsorshipBatchSchema = z.object({ ended: z.number().int(), canceled: z.number().int() });

/** Nombre maximal de pages publiques invalidées par exécution (les autres expirent d'elles-mêmes en dix minutes). */
const MAX_REVALIDATIONS = 500;

export type JobStatus = 'succeeded' | 'partial' | 'failed';

export type ExpirationJobSummary = {
  ok: boolean;
  status: JobStatus;
  expired: number;
  expirationFailures: number;
  remindersCreated: number;
  emailsSent: number;
  emailsFailed: number;
  /** « smtp_not_configured » si aucun e-mail n'a pu partir faute de configuration. */
  emailsSkipped: 'smtp_not_configured' | null;
  truncated: boolean;
  /** Étapes dont l'appel à la base a échoué (noms d'étapes seulement). */
  failedSteps: string[];
  /** Mises en avant arrivées à leur terme pendant cette exécution. */
  sponsorshipsEnded?: number;
};

export type JobDependencies = {
  admin?: AdminClient;
  mailer?: Mailer | null;
  now?: () => number;
};

export async function runExpirationJob(
  args: { requestId: string } & JobDependencies,
): Promise<ExpirationJobSummary> {
  const admin = args.admin ?? createAdminClient();
  const mailer = args.mailer === undefined ? getMailer() : args.mailer;
  const now = args.now ?? Date.now;
  const startedAt = now();
  const deadlineMs = startedAt + TIME_BUDGET_MS;

  const summary: ExpirationJobSummary = {
    ok: true,
    status: 'succeeded',
    expired: 0,
    expirationFailures: 0,
    remindersCreated: 0,
    emailsSent: 0,
    emailsFailed: 0,
    emailsSkipped: null,
    truncated: false,
    failedSteps: [],
    sponsorshipsEnded: 0,
  };
  const details: Record<string, Json> = {};

  // Ouverture du journal : une panne ici ne doit pas empêcher la tâche de s'exécuter.
  let runId: string | null = null;
  const opened = await admin.rpc('start_scheduled_job_run', {
    p_job_name: EXPIRATION_JOB_NAME,
    p_request_id: args.requestId,
  });
  if (opened.error || typeof opened.data !== 'string') {
    logger.error('cron_run_log_failed', {
      step: 'start',
      sqlState: opened.error?.code,
      requestId: args.requestId,
    });
  } else {
    runId = opened.data;
  }

  // 1. Expiration.
  try {
    const expired = await expireDueSubscriptions(admin, {
      requestId: args.requestId,
      deadlineMs,
      now,
    });
    summary.expired = expired.processed;
    summary.expirationFailures = expired.failed;
    summary.truncated ||= expired.truncated;
    details.expire = {
      processed: expired.processed,
      failed: expired.failed,
      batches: expired.batches,
      truncated: expired.truncated,
      errorCodes: expired.errorCodes,
      ...(expired.rpcError ? { rpcError: expired.rpcError } : {}),
    };
    if (expired.rpcError) summary.failedSteps.push('expire');

    // Les pages publiques des restaurants désactivés sont invalidées tout de suite (sinon elles resteraient servies 10 minutes).
    for (const slug of expired.slugs.slice(0, MAX_REVALIDATIONS)) revalidateRestaurantPages(slug);
  } catch {
    summary.failedSteps.push('expire');
    details.expire = { rpcError: 'exception' };
    logger.error('cron_step_failed', { step: 'expire', requestId: args.requestId });
  }

  // 2. Mises en avant échues.
  try {
    const response = await admin.rpc('expire_due_sponsorships', {
      p_limit: SPONSORSHIP_BATCH,
      p_request_id: args.requestId,
    });
    if (response.error) {
      summary.failedSteps.push('sponsorships');
      details.sponsorships = { rpcError: response.error.code ?? 'unknown' };
    } else {
      const batch = sponsorshipBatchSchema.parse(response.data);
      summary.sponsorshipsEnded = batch.ended;
      summary.truncated ||= batch.ended >= SPONSORSHIP_BATCH || batch.canceled >= SPONSORSHIP_BATCH;
      details.sponsorships = { ended: batch.ended, canceled: batch.canceled };
    }
  } catch {
    summary.failedSteps.push('sponsorships');
    details.sponsorships = { rpcError: 'exception' };
    logger.error('cron_step_failed', { step: 'sponsorships', requestId: args.requestId });
  }

  // 3. Rappels.
  try {
    const reminders = await enqueueExpiryReminders(admin);
    summary.remindersCreated = reminders.created;
    details.reminders = {
      created: reminders.created,
      batches: reminders.batches,
      ...(reminders.rpcError ? { rpcError: reminders.rpcError } : {}),
    };
    if (reminders.rpcError) summary.failedSteps.push('reminders');
  } catch {
    summary.failedSteps.push('reminders');
    details.reminders = { rpcError: 'exception' };
    logger.error('cron_step_failed', { step: 'reminders', requestId: args.requestId });
  }

  // 4. E-mails.
  if (mailer === null) {
    summary.emailsSkipped = 'smtp_not_configured';
    details.emails = { skipped: 'smtp_not_configured' };
  } else {
    try {
      const delivery = await deliverPendingEmails({
        admin,
        mailer,
        loadMessages,
        siteUrl: clientEnv.NEXT_PUBLIC_SITE_URL,
        deadlineMs,
        now,
      });
      summary.emailsSent = delivery.sent;
      summary.emailsFailed = delivery.failed;
      summary.truncated ||= delivery.truncated;
      details.emails = {
        claimed: delivery.claimed,
        sent: delivery.sent,
        failed: delivery.failed,
        errorCodes: delivery.errorCodes,
        truncated: delivery.truncated,
        ...(delivery.rpcError ? { rpcError: delivery.rpcError } : {}),
      };
      if (delivery.rpcError) summary.failedSteps.push('emails');
    } catch {
      summary.failedSteps.push('emails');
      details.emails = { rpcError: 'exception' };
      logger.error('cron_step_failed', { step: 'emails', requestId: args.requestId });
    }
  }

  // Résultat : « failed » si une étape n'a pas pu parler à la base ; « partial » si des lignes ont échoué (elles seront reprises) ;
  // sinon « succeeded ». Un e-mail refusé n'est pas une erreur de la tâche : il a sa propre reprise.
  summary.status =
    summary.failedSteps.length > 0
      ? 'failed'
      : summary.expirationFailures > 0
        ? 'partial'
        : 'succeeded';
  summary.ok = summary.status !== 'failed';

  if (runId !== null) {
    const closed = await admin.rpc('finish_scheduled_job_run', {
      p_run_id: runId,
      p_status: summary.status,
      p_processed:
        summary.expired + (summary.sponsorshipsEnded ?? 0) + summary.remindersCreated + summary.emailsSent,
      p_errors: summary.expirationFailures + summary.failedSteps.length,
      p_details: { ...details, durationMs: now() - startedAt, truncated: summary.truncated },
    });
    if (closed.error) {
      logger.error('cron_run_log_failed', {
        step: 'finish',
        sqlState: closed.error.code,
        requestId: args.requestId,
      });
    }
  }

  const level = summary.status === 'succeeded' ? 'info' : 'error';
  logger[level]('cron_expire_subscriptions', {
    requestId: args.requestId,
    status: summary.status,
    expired: summary.expired,
    expirationFailures: summary.expirationFailures,
    sponsorshipsEnded: summary.sponsorshipsEnded,
    remindersCreated: summary.remindersCreated,
    emailsSent: summary.emailsSent,
    emailsFailed: summary.emailsFailed,
    truncated: summary.truncated,
    failedSteps: summary.failedSteps,
  });
  return summary;
}
