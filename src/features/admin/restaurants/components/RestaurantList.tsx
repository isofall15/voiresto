import type { ReactNode } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Text } from '@/components/ui/Text';
import { localizedName } from '@/features/geography/services/localize';
import { RestaurantStatusBadge } from '@/features/restaurants/components/StatusBadges';
import type { GeoCountry } from '@/features/geography/types/geography';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { FilterButtons } from '../../components/FilterButtons';
import { Pagination } from '../../components/Pagination';
import { queryOf } from '../../schemas/list-params';
import { searchRestaurantsAction } from '../actions/search-restaurants';
import { RESTAURANT_STATUSES, type RestaurantFilters } from '../schemas/restaurant-filters';
import type { AdminRestaurantPage } from '../types/restaurant';
import { GeoFilter } from './GeoFilter';

type RestaurantListProps = {
  locale: Locale;
  filters: RestaurantFilters;
  result: AdminRestaurantPage;
  countries: readonly GeoCountry[];
  /** Unités choisies, de la plus haute à la plus fine, pour retrouver les listes. */
  unitIds: string[];
  /** Commande d'export, seulement pour qui en a la permission. */
  exportControl?: ReactNode;
};

/** Liste des restaurants : filtres envoyés au serveur, 20 par page, une carte par restaurant. */
export async function RestaurantList({
  locale,
  filters,
  result,
  countries,
  unitIds,
  exportControl,
}: RestaurantListProps) {
  const t = await getTranslations('admin.restaurants');
  const statuses = await getTranslations('manageRestaurants.status');
  const format = await getFormatter();
  const { page, q, ...criteria } = filters;
  const query = queryOf(criteria, Boolean(q));

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <Heading level={1}>{t('title')}</Heading>

        {/* La clé reconstruit le formulaire quand les filtres appliqués changent. */}
        <form
          key={JSON.stringify(filters)}
          action={searchRestaurantsAction}
          aria-label={t('filtersLabel')}
          className="grid gap-4 md:grid-cols-2"
        >
          <input type="hidden" name="locale" value={locale} />
          <Input id="q" name="q" type="search" label={t('searchLabel')} defaultValue={q ?? ''} maxLength={100} />
          <Select id="status" name="status" label={t('statusLabel')} defaultValue={filters.status ?? ''}>
            <option value="">{t('all')}</option>
            {RESTAURANT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statuses(status)}
              </option>
            ))}
          </Select>
          <div className="md:col-span-2">
            <GeoFilter
              locale={locale}
              countries={countries}
              country={filters.country ?? ''}
              unit={filters.unit ?? ''}
              unitIds={unitIds}
            />
          </div>
          <Input id="from" name="from" type="date" label={t('fromLabel')} defaultValue={filters.from ?? ''} />
          <Input id="to" name="to" type="date" label={t('toLabel')} defaultValue={filters.to ?? ''} />
          <FilterButtons href="/admin/restaurants" submit={t('filter')} reset={t('reset')} />
        </form>

        <Text className="font-bold">{t('count', { count: result.total })}</Text>
        {exportControl}
        {result.restaurants.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}

        <ul aria-label={t('listLabel')} className="flex flex-col gap-3">
          {result.restaurants.map((restaurant) => (
            <li key={restaurant.id}>
              <Card>
                <Link
                  href={`/admin/restaurants/${restaurant.id}`}
                  prefetch={false}
                  className="flex flex-col gap-2 p-4 hover:bg-green-50"
                >
                  <span className="text-lg font-bold break-words text-green-800 underline">{restaurant.name}</span>
                  <span className="text-base break-words text-ink">
                    {[
                      restaurant.neighborhood,
                      restaurant.commune?.name,
                      restaurant.countries
                        ? localizedName(restaurant.countries.iso2, restaurant.countries.names, locale)
                        : null,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <RestaurantStatusBadge status={restaurant.status} />
                    <Badge tone="neutral" icon={restaurant.is_publicly_visible ? 'eye' : 'eyeOff'}>
                      {restaurant.is_publicly_visible ? t('visible') : t('hidden')}
                    </Badge>
                    {restaurant.deactivated_by_admin_at ? <Badge tone="error">{t('adminHold')}</Badge> : null}
                  </span>
                  <span className="text-sm text-ink-muted">
                    {t('registeredOn', {
                      date: format.dateTime(new Date(restaurant.created_at), { dateStyle: 'medium', timeZone: 'UTC' }),
                    })}
                  </span>
                </Link>
              </Card>
            </li>
          ))}
        </ul>

        <Pagination pathname="/admin/restaurants" query={query} page={page} pageCount={result.pageCount} />
      </Container>
    </main>
  );
}
