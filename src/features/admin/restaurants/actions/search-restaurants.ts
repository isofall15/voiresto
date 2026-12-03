'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getPathname } from '@/i18n/navigation';
import { locales } from '@/i18n/config';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { formFields, queryOf } from '../../schemas/list-params';
import { rememberSearch } from '../../services/search-memory';
import { parseRestaurantFilters } from '../schemas/restaurant-filters';

const field = z.string().max(300);
const FIELDS = ['locale', 'q', 'status', 'country', 'unit', 'from', 'to'] as const;

/** Envoi des filtres des restaurants : le texte tapé reste côté serveur, les autres filtres vont dans l'adresse. */
const search = safeAction({
  name: 'admin.restaurants-search',
  access: { kind: 'permission', permission: 'restaurants:read_all' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: z.strictObject({
    locale: z.enum(locales),
    q: field,
    status: field,
    country: field,
    unit: field,
    from: field,
    to: field,
  }),
  handler: async ({ input }) => {
    const { q, status, country, unit, from, to } = parseRestaurantFilters(input, input.q);
    await rememberSearch('restaurants', q);
    const query = queryOf({ status, country, unit, from, to }, Boolean(q));
    return getPathname({ href: { pathname: '/admin/restaurants', query }, locale: input.locale });
  },
});

export async function searchRestaurantsAction(data: FormData): Promise<void> {
  const result = await search(formFields(data, FIELDS));
  if (!result.ok) throw new Error(`Recherche des restaurants refusée (${result.error.code})`);
  redirect(result.data);
}
