import { z } from 'zod';
import { first, isoDay, lenient, pageNumber, type SearchParams } from '../../schemas/list-params';
import { sanitizeSearch } from '../../users/schemas/user-filters';

/** Restaurants affichés par page : jamais la liste entière. */
export const RESTAURANTS_PAGE_SIZE = 20;

export const RESTAURANT_STATUSES = [
  'draft',
  'pending_payment',
  'active',
  'inactive',
  'suspended',
  'archived',
] as const;
export type RestaurantStatusFilter = (typeof RESTAURANT_STATUSES)[number];

export type RestaurantFilters = {
  q?: string | undefined;
  status?: RestaurantStatusFilter | undefined;
  country?: string | undefined;
  /** Unité administrative la plus fine choisie (région, département, commune…). */
  unit?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page: number;
};

const id = z.uuid();

/** `search` est le texte tapé : il ne vient jamais de l'adresse (voir services/search-memory.ts). */
export function parseRestaurantFilters(params: SearchParams, search = ''): RestaurantFilters {
  const country = lenient(id, first(params, 'country'));
  return {
    q: sanitizeSearch(search) || undefined,
    status: lenient(z.enum(RESTAURANT_STATUSES), first(params, 'status')),
    country,
    unit: country ? lenient(id, first(params, 'unit')) : undefined,
    from: lenient(isoDay, first(params, 'from')),
    to: lenient(isoDay, first(params, 'to')),
    page: pageNumber(params),
  };
}
