import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ExportButton } from '@/features/admin/components/ExportButton';
import { holds } from '@/features/admin/queries/held-permissions';
import { exportRestaurantsAction } from '@/features/admin/restaurants/actions/export-restaurants';
import { RestaurantList } from '@/features/admin/restaurants/components/RestaurantList';
import { getUnitChain } from '@/features/admin/restaurants/queries/get-unit-chain';
import { listRestaurants } from '@/features/admin/restaurants/queries/list-restaurants';
import { parseRestaurantFilters } from '@/features/admin/restaurants/schemas/restaurant-filters';
import { queryOf, type SearchParams } from '@/features/admin/schemas/list-params';
import { recallSearch } from '@/features/admin/services/search-memory';
import { listGeoCountries } from '@/features/geography/queries/geography-reads';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type RestaurantsPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.restaurants' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Restaurants : permission « restaurants:read_all » ; filtres validés, 20 par page.
export default async function RestaurantsPage({ params, searchParams }: RestaurantsPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'restaurants:read_all');
  const query = await searchParams;
  const filters = parseRestaurantFilters(query, await recallSearch('restaurants', query));
  const [result, countries, unitIds, canExport] = await Promise.all([
    listRestaurants(context.supabase, filters),
    listGeoCountries(locale),
    filters.unit ? getUnitChain(context.supabase, filters.unit) : Promise.resolve([]),
    holds(context, 'exports:create'),
  ]);
  const { status, country, unit, from, to, q } = filters;

  return (
    <RestaurantList
      locale={locale}
      filters={filters}
      result={result}
      countries={countries}
      unitIds={unitIds}
      exportControl={
        canExport ? (
          <ExportButton
            run={exportRestaurantsAction.bind(null, {
              locale,
              query: queryOf({ status, country, unit, from, to }, Boolean(q)),
            })}
          />
        ) : undefined
      }
    />
  );
}
