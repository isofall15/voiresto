import type { ReactNode } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Text } from '@/components/ui/Text';
import { SubscriptionBadge } from '@/features/restaurants/components/StatusBadges';
import { Link } from '@/i18n/navigation';
import { FilterButtons } from '../../components/FilterButtons';
import { Pagination } from '../../components/Pagination';
import { queryOf } from '../../schemas/list-params';
import type { AdminSubscription } from '../queries/list-subscriptions';
import { SUBSCRIPTION_STATUSES, type SubscriptionFilters } from '../schemas/subscription-filters';

type SubscriptionListProps = {
  filters: SubscriptionFilters;
  result: { items: AdminSubscription[]; total: number; pageCount: number };
  /** Commande d'export, seulement pour qui en a la permission. */
  exportControl?: ReactNode;
};

/** Liste des abonnements : filtres dans l'adresse (aucun texte saisi), 20 par page, l'échéance la plus proche d'abord. */
export async function SubscriptionList({ filters, result, exportControl }: SubscriptionListProps) {
  const t = await getTranslations('admin.subscriptions');
  const statuses = await getTranslations('manageRestaurants.subscription');
  const format = await getFormatter();
  const { page, ...criteria } = filters;

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <Heading level={1}>{t('title')}</Heading>

        {/* Formulaire « GET » : il fonctionne sans JavaScript. La clé le reconstruit quand les filtres changent. */}
        <form key={JSON.stringify(filters)} method="get" aria-label={t('filtersLabel')} className="grid gap-4 md:grid-cols-2">
          <Select id="status" name="status" label={t('statusLabel')} defaultValue={filters.status ?? ''}>
            <option value="">{t('all')}</option>
            {SUBSCRIPTION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statuses(status)}
              </option>
            ))}
          </Select>
          <Input id="from" name="from" type="date" label={t('fromLabel')} defaultValue={filters.from ?? ''} />
          <Input id="to" name="to" type="date" label={t('toLabel')} defaultValue={filters.to ?? ''} />
          <FilterButtons href="/admin/subscriptions" submit={t('filter')} reset={t('reset')} />
        </form>

        <Text className="font-bold">{t('count', { count: result.total })}</Text>
        {exportControl}
        {result.items.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}

        <ul aria-label={t('listLabel')} className="flex flex-col gap-3">
          {result.items.map((item) => (
            <li key={item.id}>
              <Card>
                <Link
                  href={`/admin/subscriptions/${item.id}`}
                  prefetch={false}
                  className="flex flex-col gap-2 p-4 hover:bg-green-50"
                >
                  <span className="text-lg font-bold break-words text-green-800 underline">
                    {item.restaurants?.name ?? t('unknownRestaurant', { reference: item.restaurant_id.slice(0, 8) })}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <SubscriptionBadge status={item.status} />
                  </span>
                  <span className="text-sm text-ink-muted">
                    {item.expires_at
                      ? t('expiresOn', {
                          date: format.dateTime(new Date(item.expires_at), { dateStyle: 'medium', timeZone: 'UTC' }),
                        })
                      : t('noExpiry')}
                  </span>
                </Link>
              </Card>
            </li>
          ))}
        </ul>

        <Pagination
          pathname="/admin/subscriptions"
          query={queryOf(criteria)}
          page={page}
          pageCount={result.pageCount}
        />
      </Container>
    </main>
  );
}
