import { z } from 'zod';
import { PAYMENT_METHODS } from '@/lib/payments/methods';

/** Produits facturés : l'abonnement d'un restaurant, et sa mise en avant (« Sponsorisé »). */
export const PLAN_CODES = ['restaurant_base', 'restaurant_sponsorship'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const AMOUNT_MAX_LENGTH = 20;

export const createPriceSchema = z.strictObject({
  planCode: z.enum(PLAN_CODES),
  currencyCode: z.string().regex(/^[A-Z]{3}$/),
  /** Montant en unité principale, tel que saisi (« 3000 », « 59,50 ») ; le serveur le convertit en unité minimale. */
  amount: z.string().trim().min(1).max(AMOUNT_MAX_LENGTH),
});

export const setPaymentMethodSchema = z.strictObject({
  countryId: z.uuid(),
  method: z.enum(PAYMENT_METHODS),
  active: z.boolean(),
});
