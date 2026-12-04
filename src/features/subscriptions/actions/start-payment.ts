'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { startPaymentSchema } from '../schemas/subscription';
import { startSubscriptionPayment } from '../services/start-payment';
import type { StartPaymentResult } from '../types/subscription';

/**
 * Démarre le paiement de l'abonnement d'un restaurant. Garde : propriétaire du restaurant (`access.kind === 'owner'`). Le navigateur
 * n'envoie que le restaurant, le moyen choisi et la langue : le prix est calculé par le serveur depuis `pricing_plans`, et le
 * paiement n'est JAMAIS confirmé ici (seul un webhook signé le confirme). La tentative est consignée dans `audit_logs`.
 */
export const startPaymentAction = safeAction({
  name: 'payment.start',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.paymentStart,
  schema: startPaymentSchema,
  handler: async ({ input, auth, requestId }): Promise<StartPaymentResult> =>
    startSubscriptionPayment({
      supabase: auth.supabase,
      restaurantId: input.restaurantId,
      method: input.method,
      locale: input.locale,
      requestId,
      userId: auth.userId,
    }),
  audit: {
    action: 'payment.start',
    resourceType: 'payment',
    resourceId: (_input, result) =>
      result && result.outcome === 'redirect' ? result.paymentId : undefined,
  },
});

/**
 * Démarre le paiement d'un mois de mise en avant « Sponsorisé » : mêmes gardes, mêmes champs et même circuit que
 * l'abonnement ; le tarif est celui de la mise en avant et la base refuse un restaurant qui n'est pas visible du public.
 */
export const startSponsorshipPaymentAction = safeAction({
  name: 'payment.start_sponsorship',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.paymentStart,
  schema: startPaymentSchema,
  handler: async ({ input, auth, requestId }): Promise<StartPaymentResult> =>
    startSubscriptionPayment({
      supabase: auth.supabase,
      restaurantId: input.restaurantId,
      method: input.method,
      locale: input.locale,
      requestId,
      userId: auth.userId,
      purpose: 'sponsorship',
    }),
  audit: {
    action: 'payment.start',
    resourceType: 'payment',
    resourceId: (_input, result) =>
      result && result.outcome === 'redirect' ? result.paymentId : undefined,
  },
});
