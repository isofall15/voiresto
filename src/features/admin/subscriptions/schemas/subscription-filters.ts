import { z } from 'zod';
import { first, isoDay, lenient, pageNumber, type SearchParams } from '../../schemas/list-params';

export const SUBSCRIPTIONS_PAGE_SIZE = 20;

export const SUBSCRIPTION_STATUSES = ['pending', 'active', 'expired', 'suspended', 'canceled', 'payment_failed'] as const;

export type SubscriptionFilters = {
  status?: (typeof SUBSCRIPTION_STATUSES)[number] | undefined;
  /** Bornes de la date d'expiration. */
  from?: string | undefined;
  to?: string | undefined;
  page: number;
};

export function parseSubscriptionFilters(params: SearchParams): SubscriptionFilters {
  return {
    status: lenient(z.enum(SUBSCRIPTION_STATUSES), first(params, 'status')),
    from: lenient(isoDay, first(params, 'from')),
    to: lenient(isoDay, first(params, 'to')),
    page: pageNumber(params),
  };
}
