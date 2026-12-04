import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { localizedName } from '@/features/geography/services/localize';
import { RestaurantStatusBadge, SubscriptionBadge } from '@/features/restaurants/components/StatusBadges';
import type { RestaurantStatus, SubscriptionStatus } from '@/features/restaurants/types/restaurant';
import type { Locale } from '@/i18n/config';
import { intlLocale } from '@/i18n/formats';
import { formatMinorAmount } from '@/lib/payments/pricing';
import type { Statistics } from '../queries/get-statistics';
import type { Period } from '../schemas/period';
import { ShareBar } from './ShareBar';

type StatisticsViewProps = {
  locale: Locale;
  period: Period;
  statistics: Statistics;
};

/**
 * Tableau simple, qui défile de côté sur un petit écran sans faire défiler la page. La zone défilante reçoit le focus : elle
 * se parcourt aussi au clavier.
 */
function Table({ label, headers, rows }: { label: string; headers: string[]; rows: ReactNode[][] }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- zone défilante : accès au clavier exigé
    <div role="region" aria-label={label} tabIndex={0} className="max-w-full overflow-x-auto rounded-lg border border-line">
      <table aria-label={label} className="w-full text-start text-base text-ink">
        <thead className="bg-surface">
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col" className="px-3 py-2 text-start font-bold">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-t border-line">
              {row.map((cell, position) => (
                <td key={position} className="px-3 py-2 align-middle">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardBody>
        <p className="text-sm font-bold text-ink-muted">{label}</p>
        <p className="text-2xl font-bold text-green-800">{value}</p>
      </CardBody>
    </Card>
  );
}

/** Statistiques globales : grands chiffres, répartitions en tableaux avec des barres légères, revenus par mois et devise. */
export async function StatisticsView({ locale, period, statistics }: StatisticsViewProps) {
  const t = await getTranslations('admin.stats');
  const number = new Intl.NumberFormat(intlLocale(locale));
  const { users, restaurants, subscriptions, revenue } = statistics;
  const subscriptionTotal = Object.values(subscriptions).reduce((total, value) => total + value, 0);

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          <Text tone="muted">{t('freshness')}</Text>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Figure label={t('users')} value={number.format(users.total)} />
          <Figure label={t('suspendedUsers')} value={number.format(users.suspended)} />
          <Figure label={t('restaurants')} value={number.format(restaurants.total)} />
          <Figure label={t('visible')} value={number.format(statistics.visible_restaurants)} />
        </div>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('byStatus')}</Heading>
          {restaurants.total === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}
          <Table
            label={t('byStatus')}
            headers={[t('status'), t('number'), t('share')]}
            rows={Object.entries(restaurants.by_status).map(([status, value]) => [
              <RestaurantStatusBadge key="status" status={status as RestaurantStatus} />,
              number.format(value),
              <ShareBar key="bar" value={value} total={restaurants.total} />,
            ])}
          />
        </section>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('byCountry')}</Heading>
          <Table
            label={t('byCountry')}
            headers={[t('country'), t('total'), t('status')]}
            rows={statistics.by_country.map((country) => [
              localizedName(country.iso2, country.names, locale),
              number.format(country.total),
              <span key="detail" className="flex flex-wrap gap-2">
                {Object.entries(country.by_status).map(([status, value]) => (
                  <span key={status} className="inline-flex items-center gap-1">
                    <RestaurantStatusBadge status={status as RestaurantStatus} />
                    <span className="font-bold">{number.format(value)}</span>
                  </span>
                ))}
              </span>,
            ])}
          />
        </section>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('subscriptions')}</Heading>
          <Table
            label={t('subscriptions')}
            headers={[t('status'), t('number'), t('share')]}
            rows={Object.entries(subscriptions).map(([status, value]) => [
              <SubscriptionBadge key="status" status={status as SubscriptionStatus} />,
              number.format(value),
              <ShareBar key="bar" value={value} total={subscriptionTotal} />,
            ])}
          />
        </section>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('revenue')}</Heading>
          <form
            key={`${period.from}:${period.to}`}
            method="get"
            aria-label={t('periodLabel')}
            className="grid gap-4 md:grid-cols-3"
          >
            <Input id="from" name="from" type="date" label={t('fromLabel')} defaultValue={period.from} />
            <Input id="to" name="to" type="date" label={t('toLabel')} defaultValue={period.to} />
            <div className="flex flex-col justify-end">
              <Button type="submit" icon="search" fullWidth>
                {t('apply')}
              </Button>
            </div>
          </form>
          {revenue.length === 0 ? (
            <Alert tone="info">{t('noRevenue')}</Alert>
          ) : (
            <Table
              label={t('revenue')}
              headers={[t('month'), t('payments'), t('gross'), t('refunded'), t('net')]}
              rows={revenue.map((line) => {
                const money = (amount: number) =>
                  formatMinorAmount(amount, line.currency_code, line.decimals, locale);
                return [
                  <span key="month" dir="ltr" className="whitespace-nowrap">
                    {line.month}
                  </span>,
                  number.format(line.payments),
                  money(line.gross_minor),
                  money(line.refunded_minor),
                  money(line.gross_minor - line.refunded_minor),
                ];
              })}
            />
          )}
        </section>
      </Container>
    </main>
  );
}
