import { z } from 'zod';
import { locales } from '@/i18n/config';
import { PAYMENT_METHODS } from '@/lib/payments/methods';
import { uuidSchema } from '@/lib/validation';

/**
 * Démarrage d'un paiement. Le navigateur n'envoie QUE le restaurant, le moyen choisi et la langue (pour l'adresse de retour) :
 * AUCUN montant, aucune devise, aucune période (un champ en plus est refusé par le schéma strict). Le prix est calculé par le
 * serveur depuis `pricing_plans`.
 */
export const startPaymentSchema = z.strictObject({
  restaurantId: uuidSchema,
  method: z.enum(PAYMENT_METHODS),
  locale: z.enum(locales),
});

export type StartPaymentInput = z.output<typeof startPaymentSchema>;

/** Référence interne d'un paiement (« PAY- » et 20 caractères hexadécimaux), telle que la base la génère. */
export const paymentReferenceSchema = z.string().regex(/^PAY-[0-9A-F]{20}$/);

/** Réponse de `begin_subscription_payment` ou `begin_sponsorship_payment` : relue avec un schéma strict plutôt que crue sur parole. */
export const beginPaymentResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    payment_id: z.uuid(),
    internal_reference: paymentReferenceSchema,
    amount_minor: z.number().int().positive(),
    currency_code: z.string().regex(/^[A-Z]{3}$/),
    covers_from: z.string(),
    covers_to: z.string(),
  }),
  z.object({
    ok: z.literal(false),
    code: z.enum([
      'not_found',
      'restaurant_not_payable',
      'restaurant_not_eligible',
      'subscription_not_payable',
      'price_changed',
      'payment_in_progress',
    ]),
    internal_reference: paymentReferenceSchema.optional(),
  }),
]);

export type BeginPaymentResult = z.output<typeof beginPaymentResultSchema>;

/** Réponse de `process_payment_webhook`. */
export const webhookOutcomeSchema = z.object({
  outcome: z.enum([
    'confirmed',
    'already_confirmed',
    'failed',
    'canceled',
    'noted',
    'refunded',
    'refund_failed',
    'duplicate',
    'ignored',
  ]),
  reason: z.string().optional(),
  payment_id: z.uuid().optional(),
  restaurant_id: z.uuid().optional(),
  subscription_status: z.string().optional(),
  restaurant_activated: z.boolean().optional(),
});

export type WebhookOutcome = z.output<typeof webhookOutcomeSchema>;
