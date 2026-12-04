import { isPaymentMethod } from '@/lib/payments/methods';
import type { PaymentRow, PaymentStatus } from '../types/subscription';

/** Colonnes lues pour un paiement affiché (restaurant et décimales de la devise inclus). */
export const PAYMENT_SELECT =
  'id, restaurant_id, internal_reference, purpose, status, amount_minor, currency_code, method, failure_code, initiated_at, covers_to, restaurants(name), currencies(decimals)';

type Embedded<T> = T | T[] | null;

/** Une relation à un seul enregistrement arrive comme objet ou, selon les types générés, comme liste d'un élément. */
function one<T>(value: Embedded<T>): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export type RawPayment = {
  restaurant_id: string;
  internal_reference: string;
  purpose?: string | null;
  status: PaymentStatus;
  amount_minor: number;
  currency_code: string;
  method: string | null;
  failure_code: string | null;
  initiated_at: string;
  covers_to: string | null;
  restaurants: Embedded<{ name: string }>;
  currencies: Embedded<{ decimals: number }>;
};

export function toPaymentRow(raw: RawPayment): PaymentRow & {
  restaurantId: string;
  failureCode: string | null;
  coversTo: string | null;
} {
  return {
    restaurantId: raw.restaurant_id,
    reference: raw.internal_reference,
    restaurantName: one(raw.restaurants)?.name ?? '',
    status: raw.status,
    amountMinor: raw.amount_minor,
    currencyCode: raw.currency_code,
    decimals: one(raw.currencies)?.decimals ?? 0,
    method: isPaymentMethod(raw.method) ? raw.method : null,
    initiatedAt: raw.initiated_at,
    failureCode: raw.failure_code,
    coversTo: raw.covers_to,
    ...(raw.purpose === 'sponsorship' ? { purpose: 'sponsorship' as const } : {}),
  };
}
