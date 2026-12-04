import 'server-only';
import type { PaymentEvent } from '@/lib/payments/provider';
import type { PaymentMethod } from '@/lib/payments/methods';
import { logger } from '@/lib/security/logger';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Json } from '@/lib/supabase/database.types';
import { PENDING_PAYMENT_TTL_MINUTES } from '../types/subscription';
import {
  beginPaymentResultSchema,
  webhookOutcomeSchema,
  type BeginPaymentResult,
  type WebhookOutcome,
} from '../schemas/subscription';

/**
 * Écritures de paiement : le SEUL endroit de la fonctionnalité qui utilise le client administrateur (clé de service). Aucun
 * client n'a de chemin d'écriture vers les paiements (RLS et déclencheurs de la base) ; ces fonctions sont appelées
 *  - par l'action de démarrage d'un paiement, APRÈS `safeAction` (identité et propriété du restaurant vérifiées) ;
 *  - par le traitement du webhook, APRÈS la vérification de la signature.
 * Exception documentée à la règle « la clé de service n'est pas utilisée pour l'opération d'un utilisateur ordinaire » (même
 * esprit que `markPendingPayment`, docs/security.md, section 3, règle 6) : la base refuse tout autre chemin.
 */

/** Crée la tentative de paiement : la base RELIT le prix (aucun montant n'est transmis) et verrouille l'abonnement. */
export async function beginSubscriptionPayment(args: {
  restaurantId: string;
  providerCode: string;
  method: PaymentMethod;
  pricingPlanId: string;
  requestId: string;
}): Promise<BeginPaymentResult> {
  const { data, error } = await createAdminClient().rpc('begin_subscription_payment', {
    p_restaurant_id: args.restaurantId,
    p_provider_code: args.providerCode,
    p_method: args.method,
    p_pricing_plan_id: args.pricingPlanId,
    p_pending_ttl_minutes: PENDING_PAYMENT_TTL_MINUTES,
    p_request_id: args.requestId,
  });
  if (error) {
    // Code SQLSTATE seulement : le message de la base peut citer des valeurs.
    logger.error('payment_begin_failed', { sqlState: error.code, requestId: args.requestId });
    throw new Error(`Création du paiement impossible (code ${error.code})`);
  }
  const parsed = beginPaymentResultSchema.safeParse(data);
  if (!parsed.success) throw new Error('Réponse inattendue de begin_subscription_payment');
  return parsed.data;
}

/** Même chose pour un mois de mise en avant : la base relit le prix et vérifie que le restaurant est visible du public. */
export async function beginSponsorshipPayment(args: {
  restaurantId: string;
  providerCode: string;
  method: PaymentMethod;
  pricingPlanId: string;
  requestId: string;
}): Promise<BeginPaymentResult> {
  const { data, error } = await createAdminClient().rpc('begin_sponsorship_payment', {
    p_restaurant_id: args.restaurantId,
    p_provider_code: args.providerCode,
    p_method: args.method,
    p_pricing_plan_id: args.pricingPlanId,
    p_pending_ttl_minutes: PENDING_PAYMENT_TTL_MINUTES,
    p_request_id: args.requestId,
  });
  if (error) {
    logger.error('payment_begin_failed', { sqlState: error.code, requestId: args.requestId });
    throw new Error(`Création du paiement impossible (code ${error.code})`);
  }
  const parsed = beginPaymentResultSchema.safeParse(data);
  if (!parsed.success) throw new Error('Réponse inattendue de begin_sponsorship_payment');
  return parsed.data;
}

/** Mémorise la référence du paiement chez le prestataire (tant que la tentative est en attente). */
export async function attachProviderReference(
  paymentId: string,
  providerReference: string,
): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('payments')
    .update({ provider_reference: providerReference })
    .eq('id', paymentId)
    .eq('status', 'pending')
    .select('id');
  if (error) {
    logger.error('payment_reference_failed', { sqlState: error.code });
    return false;
  }
  return data.length === 1;
}

/** Une tentative que le prestataire n'a pas pu créer passe à « failed » (pending → failed, transition autorisée). */
export async function markAttemptFailed(paymentId: string, failureCode: string): Promise<void> {
  const { error } = await createAdminClient()
    .from('payments')
    .update({ status: 'failed', failure_code: failureCode, failed_at: new Date().toISOString() })
    .eq('id', paymentId)
    .eq('status', 'pending');
  if (error) logger.error('payment_mark_failed_error', { sqlState: error.code });
}

/**
 * Applique UN événement déjà authentifié : une seule transaction SQL (idempotence, rapprochement de la référence et du montant
 * attendu, paiement, journal, abonnement, restaurant, audit). Lève en cas de panne de la base : la route répond alors 500 et le
 * prestataire réessaie.
 */
export async function applyPaymentEvent(args: {
  providerCode: string;
  event: PaymentEvent;
  requestId: string;
}): Promise<WebhookOutcome> {
  const { event } = args;
  const { data, error } = await createAdminClient().rpc('process_payment_webhook', {
    p_provider_code: args.providerCode,
    p_event_id: event.eventId,
    p_event_type: event.type,
    p_internal_reference: event.internalReference,
    p_payload: event.payload as Json,
    // Une valeur absente est OMISE (la base prend NULL) : jamais de « null » envoyé là où un texte est attendu.
    ...(event.providerReference === null ? {} : { p_provider_reference: event.providerReference }),
    ...(event.amountMinor === null ? {} : { p_amount_minor: event.amountMinor }),
    ...(event.currencyCode === null ? {} : { p_currency_code: event.currencyCode }),
    ...(event.failureCode === null ? {} : { p_failure_code: event.failureCode }),
    p_request_id: args.requestId,
  });
  if (error) {
    logger.error('payment_webhook_apply_failed', {
      sqlState: error.code,
      provider: args.providerCode,
      requestId: args.requestId,
    });
    throw new Error(`Traitement du webhook impossible (code ${error.code})`);
  }
  const parsed = webhookOutcomeSchema.safeParse(data);
  if (!parsed.success) throw new Error('Réponse inattendue de process_payment_webhook');
  return parsed.data;
}
