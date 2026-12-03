import type { ReactNode } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { BackLink } from '../../components/BackLink';
import { Facts } from '../../components/Facts';
import type { AdminPaymentDetail } from '../queries/list-payments';
import { PaymentStatusBadge } from './PaymentStatusBadge';

type PaymentDetailViewProps = {
  locale: Locale;
  payment: AdminPaymentDetail;
  canReadRestaurants: boolean;
  /** Commande de remboursement, ou explication ; absente sans la permission. */
  refundControl?: ReactNode;
};

/** Détail d'un paiement : références, montant, dates, historique complet des opérations et des remboursements. */
export async function PaymentDetailView({
  locale,
  payment,
  canReadRestaurants,
  refundControl,
}: PaymentDetailViewProps) {
  const t = await getTranslations('admin.payment');
  const methods = await getTranslations('subscriptions.methods');
  const format = await getFormatter();
  const day = (value: string) =>
    format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const money = (amountMinor: number) =>
    formatMinorAmount(amountMinor, payment.currency_code, payment.currencies?.decimals ?? 0, locale);
  const reference = (value: string) => (
    <span dir="ltr" className="break-all">
      {value}
    </span>
  );
  const restaurantName = payment.restaurants?.name ?? payment.restaurant_id.slice(0, 8);

  const rows: [string, ReactNode][] = [
    [t('reference'), reference(payment.internal_reference)],
    [t('providerReference'), payment.provider_reference ? reference(payment.provider_reference) : t('none')],
    [t('provider'), payment.provider_code],
    [t('method'), payment.method ? methods(payment.method) : t('none')],
    [t('amount'), money(payment.amount_minor)],
    [t('status'), <PaymentStatusBadge key="status" status={payment.status} />],
    [
      t('restaurant'),
      canReadRestaurants ? (
        <Link
          key="restaurant"
          href={`/admin/restaurants/${payment.restaurant_id}`}
          className="font-bold text-green-700 underline"
        >
          {restaurantName}
        </Link>
      ) : (
        restaurantName
      ),
    ],
    [t('initiated'), day(payment.initiated_at)],
  ];
  if (payment.confirmed_at) rows.push([t('confirmed'), day(payment.confirmed_at)]);
  if (payment.failed_at) rows.push([t('failed'), day(payment.failed_at)]);
  if (payment.failure_code) rows.push([t('failure'), reference(payment.failure_code)]);
  if (payment.covers_from && payment.covers_to) {
    rows.push([t('period'), t('periodValue', { from: day(payment.covers_from), to: day(payment.covers_to) })]);
  }

  return (
    <main className="py-8">
      <Container className="flex max-w-2xl flex-col gap-6">
        <BackLink href="/admin/payments">{t('back')}</BackLink>
        <Heading level={1}>{t('title')}</Heading>
        <Facts rows={rows} />

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('history')}</Heading>
          {payment.transactions.length === 0 ? <Text>{t('noHistory')}</Text> : null}
          <ul aria-label={t('history')} className="flex flex-col gap-3">
            {payment.transactions.map((entry) => (
              <li key={entry.id}>
                <Card>
                  <CardBody>
                    <p className="flex flex-wrap justify-between gap-2 text-base font-bold text-ink">
                      <span>{t(`transactionType.${entry.type}`)}</span>
                      <span>{money(entry.amount_minor)}</span>
                    </p>
                    <p className="text-base text-ink">{t(`transactionStatus.${entry.status}`)}</p>
                    <p className="text-sm text-ink-muted">{day(entry.occurred_at)}</p>
                  </CardBody>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('refunds')}</Heading>
          {payment.refunds.length === 0 ? <Text>{t('noRefunds')}</Text> : null}
          <ul aria-label={t('refunds')} className="flex flex-col gap-3">
            {payment.refunds.map((refund) => (
              <li key={refund.id}>
                <Card>
                  <CardBody>
                    <p className="text-base font-bold text-ink">{money(refund.amount_minor)}</p>
                    <p className="text-base text-ink">{t(`transactionStatus.${refund.status}`)}</p>
                    {refund.reason ? (
                      <p className="text-base break-words text-ink">{t('reason', { reason: refund.reason })}</p>
                    ) : null}
                    <p className="text-sm text-ink-muted">{day(refund.created_at)}</p>
                  </CardBody>
                </Card>
              </li>
            ))}
          </ul>
        </section>

        {refundControl}
      </Container>
    </main>
  );
}
