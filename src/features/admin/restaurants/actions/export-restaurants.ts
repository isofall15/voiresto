'use server';

import { getTranslations } from 'next-intl/server';
import { localizedName } from '@/features/geography/services/localize';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { exportRequestSchema } from '../../schemas/export';
import type { ExportFile } from '../../schemas/outcomes';
import { buildExport, collectRows } from '../../services/export';
import { recallSearch } from '../../services/search-memory';
import { restaurantQuery } from '../queries/list-restaurants';
import { parseRestaurantFilters } from '../schemas/restaurant-filters';

const COLUMNS = 'slug, name, status, is_publicly_visible, created_at, countries(iso2, names)';

type Row = {
  slug: string;
  name: string;
  status: 'draft' | 'pending_payment' | 'active' | 'inactive' | 'suspended' | 'archived';
  is_publicly_visible: boolean;
  created_at: string;
  countries: { iso2: string; names: Record<string, string> } | null;
};

/**
 * Export CSV de la liste filtrée des restaurants (« exports:create » et « restaurants:read_all ») : 5 000 lignes au plus,
 * colonnes limitées (aucune coordonnée ni information sur la personne), chaque export écrit au journal.
 */
export const exportRestaurantsAction = safeAction({
  name: 'admin.export-restaurants',
  access: { kind: 'permission', permission: 'exports:create' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: exportRequestSchema,
  audit: { action: 'admin.export', resourceType: 'restaurant', resourceId: () => undefined },
  handler: async ({ input, auth }): Promise<ExportFile> => {
    const filters = parseRestaurantFilters(input.query, await recallSearch('restaurants', input.query));
    const { rows, capped } = await collectRows<Row>(async (from, to) => {
      const { query } = await restaurantQuery(auth.supabase, filters, COLUMNS, { count: false });
      const { data, error } = await query.range(from, to);
      return { data: data as unknown as Row[] | null, error };
    });

    const t = await getTranslations({ locale: input.locale, namespace: 'admin.export' });
    const statuses = await getTranslations({ locale: input.locale, namespace: 'manageRestaurants.status' });
    const { q, status, country, unit, from, to } = filters;

    return buildExport({
      supabase: auth.supabase,
      list: 'restaurants',
      headers: (['reference', 'name', 'status', 'visible', 'country', 'createdAt'] as const).map((key) =>
        t(`columns.${key}`),
      ),
      rows: rows.map((row) => [
        row.slug,
        row.name,
        statuses(row.status),
        row.is_publicly_visible ? t('yes') : t('no'),
        row.countries ? localizedName(row.countries.iso2, row.countries.names, input.locale) : '',
        row.created_at.slice(0, 10),
      ]),
      capped,
      filters: {
        status: status ?? null,
        country: country ?? null,
        unit: unit ?? null,
        from: from ?? null,
        to: to ?? null,
        searched: Boolean(q),
      },
    });
  },
});
