import { z } from 'zod';
import { first, isoDay, lenient, pageNumber, type SearchParams } from '../../schemas/list-params';
import { sanitizeSearch } from '../../users/schemas/user-filters';

export const PAYMENTS_PAGE_SIZE = 20;

export const PAYMENT_STATUSES = [
  'pending',
  'succeeded',
  'failed',
  'canceled',
  'refunded',
  'partially_refunded',
] as const;

export type PaymentFilters = {
  /** Référence cherchée (la nôtre ou celle du prestataire). */
  q?: string | undefined;
  status?: (typeof PAYMENT_STATUSES)[number] | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page: number;
};

/** `search` est le texte tapé : il ne vient jamais de l'adresse (voir services/search-memory.ts). */
export function parsePaymentFilters(params: SearchParams, search = ''): PaymentFilters {
  return {
    q: sanitizeSearch(search) || undefined,
    status: lenient(z.enum(PAYMENT_STATUSES), first(params, 'status')),
    from: lenient(isoDay, first(params, 'from')),
    to: lenient(isoDay, first(params, 'to')),
    page: pageNumber(params),
  };
}
