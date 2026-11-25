import 'server-only';
import { serverEnv } from '@/lib/env/server';
import { verifyCronSecret } from '@/lib/security/cron-auth';
import { logger } from '@/lib/security/logger';
import { runExpirationJob, type ExpirationJobSummary } from './expiration-job';

/**
 * Traite `GET /api/cron/expire-subscriptions` (phase 19, docs/runbooks/cron.md). AUCUNE session : le secret partagé de la tâche
 * (`CRON_SECRET`, envoyé par Vercel Cron dans `Authorization: Bearer …`) est la seule authentification, comparé à temps constant AVANT
 * tout accès à la base. Tout le reste est refusé :
 *  - secret absent, mal formé ou faux : 401, SANS corps (rien n'indique ce qui manque) ;
 *  - toute autre méthode que GET (y compris HEAD, que Next.js ferait sinon répondre par GET) : 405 sans corps.
 *
 * Réponse : seulement des compteurs (jamais d'identifiant, d'adresse, de nom ni de message d'erreur). Journaux : événement et
 * compteurs ; jamais le secret ni les en-têtes de la requête. Une exécution qui échoue répond 500 (visible dans les journaux de la
 * plateforme) ; ce qui n'a pas été traité l'est à l'exécution suivante.
 */

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function empty(status: number, extra: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { ...NO_STORE, ...extra } });
}

function newRequestId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `req_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export type CronRouteDependencies = {
  run?: (args: { requestId: string }) => Promise<ExpirationJobSummary>;
  secret?: string;
};

export async function handleExpireSubscriptionsCron(
  request: Request,
  dependencies: CronRouteDependencies = {},
): Promise<Response> {
  const requestId = newRequestId();

  // Défense en profondeur : la route n'exporte que GET, mais la méthode est revérifiée ici.
  if (request.method !== 'GET') return empty(405, { Allow: 'GET' });

  const verification = verifyCronSecret(
    request.headers.get('authorization'),
    dependencies.secret ?? serverEnv.CRON_SECRET,
  );
  if (!verification.ok) {
    // Le motif reste dans les journaux ; l'appelant ne reçoit qu'un 401.
    logger.warn('cron_rejected', {
      job: 'expire-subscriptions',
      reason: verification.reason,
      requestId,
    });
    return empty(401, { 'WWW-Authenticate': 'Bearer' });
  }

  try {
    const summary = await (dependencies.run ?? runExpirationJob)({ requestId });
    return Response.json(
      {
        ok: summary.ok,
        status: summary.status,
        expired: summary.expired,
        expirationFailures: summary.expirationFailures,
        remindersCreated: summary.remindersCreated,
        emailsSent: summary.emailsSent,
        emailsFailed: summary.emailsFailed,
        emailsSkipped: summary.emailsSkipped,
        truncated: summary.truncated,
        failedSteps: summary.failedSteps,
      },
      { status: summary.ok ? 200 : 500, headers: NO_STORE },
    );
  } catch {
    logger.error('cron_failed', { job: 'expire-subscriptions', requestId });
    return empty(500);
  }
}

/** Réponse des méthodes non permises : 405 sans corps, avec la liste des méthodes acceptées. */
export function rejectCronMethod(): Response {
  return empty(405, { Allow: 'GET' });
}
