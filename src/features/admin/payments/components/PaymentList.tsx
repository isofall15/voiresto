import type { ReactNode } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { FilterButtons } from '../../components/FilterButtons';
import { Pagination } from '../../components/Pagination';
import { queryOf } from '../../schemas/list-params';
import { searchPaymentsAction } from '../actions/search-payments';
import type { AdminPayment } from '../queries/list-payments';
import { PAYMENT_STATUSES, type PaymentFilters } from '../schemas/payment-filters';
import { PaymentStatusBadge } from './PaymentStatusBadge';

type PaymentListProps = {
  locale: Locale;
  filters: PaymentFilters;
  result: { items: AdminPayment[]; total: number; pageCount: number };
  /** Commande d'export, seulement pour qui en a la permission. */
  exportControl?: ReactNode;
};

/** Liste des paiements : recherche par référence, 20 par page, les plus récents d'abord. */
export async function PaymentList({ locale, filters, result, exportControl }: PaymentListProps) {
  const t = await getTranslations('admin.payments');
  const statuses = await getTranslations('subscriptions.paymentStatus');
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
          action={searchPaymentsAction}
          aria-label={t('filtersLabel')}
          className="grid gap-4 md:grid-cols-2"
        >
          <input type="hidden" name="locale" value={locale} />
          <Input id="q" name="q" type="search" label={t('searchLabel')} defaultValue={q ?? ''} maxLength={100} dir="ltr" />
          <Select id="status" name="status" label={t('statusLabel')} defaultValue={filters.status ?? ''}>
            <option value="">{t('all')}</option>
            {PAYMENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {statuses(status)}
              </option>
            ))}
          </Select>
          <Input id="from" name="from" type="date" label={t('fromLabel')} defaultValue={filters.from ?? ''} />
          <Input id="to" name="to" type="date" label={t('toLabel')} defaultValue={filters.to ?? ''} />
          <FilterButtons href="/admin/payments" submit={t('filter')} reset={t('reset')} />
        </form>

        <Text className="font-bold">{t('count', { count: result.total })}</Text>
        {exportControl}
        {result.items.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}

        <ul aria-label={t('listLabel')} className="flex flex-col gap-3">
          {result.items.map((item) => (
            <li key={item.id}>
              <Card>
                <Link
                  href={`/admin/payments/${item.id}`}
                  prefetch={false}
                  className="flex flex-col gap-2 p-4 hover:bg-green-50"
                >
                  <span className="text-lg font-bold break-all text-green-800 underline" dir="ltr">
                    {item.internal_reference}
                  </span>
                  <span className="text-base font-bold text-ink">
                    {formatMinorAmount(item.amount_minor, item.currency_code, item.currencies?.decimals ?? 0, locale)}
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <PaymentStatusBadge status={item.status} />
                  </span>
                  <span className="text-sm text-ink-muted">
                    {t('initiatedOn', {
                      date: format.dateTime(new Date(item.initiated_at), { dateStyle: 'medium', timeZone: 'UTC' }),
                    })}
                  </span>
                </Link>
              </Card>
            </li>
          ))}
        </ul>

        <Pagination pathname="/admin/payments" query={query} page={page} pageCount={result.pageCount} />
      </Container>
    </main>
  );
}
