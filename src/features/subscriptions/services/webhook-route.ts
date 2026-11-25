import 'server-only';
import { IgnoredEventError } from '@/lib/payments/provider';
import { getRegistry } from '@/lib/payments/registry';
import { paymentEventSchema } from '@/lib/payments/webhook-event';
import { revalidateRestaurantPagesById } from '@/lib/cache/restaurant-pages';
import { getClientIp } from '@/lib/security/client-ip';
import { RateLimitedError } from '@/lib/security/errors';
import { logger } from '@/lib/security/logger';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { applyRateLimit } from '@/lib/security/pipeline';
import { hashWithServerKey } from '@/lib/security/services';
import { createAdminClient } from '@/lib/supabase/admin';
import { applyPaymentEvent } from './payment-records';

/** Taille maximale du corps d'un webhook (un événement de paiement pèse quelques centaines d'octets). */
export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/** Réponse sans corps (jamais de détail renvoyé à qui ne s'est pas authentifié). */
function empty(status: number, extra: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { ...NO_STORE, ...extra } });
}

function newRequestId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `req_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Lit le corps BRUT de la requête en s'arrêtant au-delà de la limite (un en-tête « content-length » menteur ou absent ne permet
 * pas de forcer une lecture sans fin). Retourne `null` si la limite est dépassée.
 */
async function readRawBody(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return '';

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

/**
 * Traite `POST /api/webhooks/payments/[provider]` (docs/payments.md, section 7). AUCUNE session : la signature du prestataire
 * est la seule authentification, et elle est contrôlée AVANT toute lecture du contenu. Ordre : prestataire connu (404), limite de
 * débit (429), taille (413), signature et horodatage (401, corps vide), lecture et schéma de l'événement (400), traitement
 * transactionnel et idempotent dans la base (200 ; 500 si la base est indisponible pour que le prestataire réessaie).
 *
 * Journaux : prestataire, type d'événement, résultat et identifiant de requête ; jamais le corps, la signature ni une donnée
 * personnelle.
 */
export async function handlePaymentWebhook(
  request: Request,
  providerCode: string,
): Promise<Response> {
  const requestId = newRequestId();

  // Le prestataire doit être connu ET activé dans cet environnement (le prestataire simulé n'existe jamais en production).
  const provider = /^[a-z][a-z0-9_]{1,31}$/.test(providerCode)
    ? (await getRegistry()).get(providerCode)
    : null;
  if (!provider) return empty(404);

  try {
    const ip = getClientIp(request.headers);
    await applyRateLimit(
      { requestId, ip, ipHash: hashWithServerKey(`ip:${ip}`), origin: null, fetchSite: null },
      RATE_LIMIT_RULES.paymentWebhook,
      `webhook.payments.${provider.code}`,
    );
  } catch (error) {
    if (error instanceof RateLimitedError) {
      return empty(429, { 'Retry-After': String(error.retryAfterSeconds) });
    }
    logger.error('payment_webhook_rate_limit_failed', { provider: provider.code, requestId });
    return empty(500);
  }

  const rawBody = await readRawBody(request, MAX_WEBHOOK_BODY_BYTES);
  if (rawBody === null) return empty(413);

  const verification = provider.verifyWebhook({
    rawBody,
    headers: request.headers,
    now: new Date(),
  });
  if (!verification.valid) {
    // Le motif reste dans les journaux ; le prestataire (ou l'attaquant) ne reçoit qu'un 401 sans corps.
    logger.warn('payment_webhook_rejected', {
      provider: provider.code,
      reason: verification.reason,
      requestId,
    });
    return empty(401);
  }

  let event;
  try {
    event = paymentEventSchema.parse(provider.interpretEvent(rawBody));
  } catch (error) {
    // Événement authentique mais sans objet (retrait, transfert, test...) : le prestataire doit recevoir un 200, sinon il réessaie.
    if (error instanceof IgnoredEventError) {
      logger.info('payment_webhook_ignored', { provider: provider.code, requestId });
      return Response.json(
        { received: true, outcome: 'ignored', reason: 'not_a_payment_event' },
        { status: 200, headers: NO_STORE },
      );
    }
    logger.warn('payment_webhook_malformed', { provider: provider.code, requestId });
    return empty(400);
  }

  let outcome;
  try {
    outcome = await applyPaymentEvent({ providerCode: provider.code, event, requestId });
  } catch {
    // Le détail est déjà journalisé (code SQLSTATE) ; le prestataire réessaiera, le traitement est idempotent.
    return empty(500);
  }

  // Un paiement confirmé rend le restaurant visible : ses pages publiques doivent être invalidées tout de suite (phase 17).
  // Un échec de l'invalidation n'annule rien : la page se rafraîchit d'elle-même au bout de 10 minutes.
  if (outcome.outcome === 'confirmed' && outcome.restaurant_id) {
    try {
      await revalidateRestaurantPagesById(createAdminClient(), outcome.restaurant_id);
    } catch {
      logger.warn('payment_webhook_revalidate_failed', { provider: provider.code, requestId });
    }
  }

  logger.info('payment_webhook_processed', {
    provider: provider.code,
    eventType: event.type,
    outcome: outcome.outcome,
    ...(outcome.reason ? { reason: outcome.reason } : {}),
    requestId,
  });

  return Response.json(
    {
      received: true,
      outcome: outcome.outcome,
      ...(outcome.reason ? { reason: outcome.reason } : {}),
    },
    { status: 200, headers: NO_STORE },
  );
}
