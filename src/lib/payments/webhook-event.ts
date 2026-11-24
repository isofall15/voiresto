import { z } from 'zod';

/**
 * Événement de prestataire NORMALISÉ : ce que `interpretEvent` d'un adaptateur retourne et ce que le serveur accepte d'appliquer.
 * Le schéma est STRICT (tout champ inconnu est refusé) et sert de seconde barrière après l'adaptateur : une valeur qui sortirait
 * des limites de la base (référence trop longue, montant négatif...) est refusée ici, avec un code 400, plutôt que de faire
 * échouer la transaction SQL (ce qui ferait réessayer indéfiniment le prestataire).
 */
export const PAYMENT_EVENT_TYPES = [
  'payment.succeeded',
  'payment.failed',
  'payment.canceled',
  'payment.pending',
  'refund.succeeded',
  'refund.failed',
] as const;

export type PaymentEventType = (typeof PAYMENT_EVENT_TYPES)[number];

const noControlCharacters = (value: string) => !/[\u0000-\u001f\u007f]/.test(value);

/** Charge utile conservée : valeurs simples seulement, jamais de donnée personnelle (l'adaptateur n'y met que ce qui est utile). */
const payloadSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  z.union([
    z.string().max(200).refine(noControlCharacters),
    z.number().finite(),
    z.boolean(),
    z.null(),
  ]),
);

export const paymentEventSchema = z.strictObject({
  /** Identifiant de l'événement chez le prestataire : clé d'idempotence (unique par prestataire). */
  eventId: z.string().min(1).max(200).refine(noControlCharacters),
  type: z.enum(PAYMENT_EVENT_TYPES),
  /** Référence INTERNE du paiement (celle que nous avons donnée au prestataire). */
  internalReference: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  /** Référence chez le prestataire : du paiement, ou du remboursement pour un événement de remboursement. */
  providerReference: z.string().min(1).max(120).refine(noControlCharacters).nullable(),
  /** Montant en unité minimale de la devise (entier). */
  amountMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  currencyCode: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  failureCode: z
    .string()
    .regex(/^[a-z0-9_.-]{1,64}$/)
    .nullable(),
  payload: payloadSchema.refine((value) => JSON.stringify(value).length <= 4000, {
    error: 'charge utile trop grande',
  }),
});

export type PaymentEvent = z.infer<typeof paymentEventSchema>;
