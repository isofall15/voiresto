import type { ReactNode } from 'react';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { SubscriptionBadge } from '@/features/restaurants/components/StatusBadges';
import { Link } from '@/i18n/navigation';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { BackLink } from '../../components/BackLink';
import { Facts } from '../../components/Facts';
import type { AdminSubscription } from '../queries/list-subscriptions';

type SubscriptionDetailViewProps = {
  subscription: AdminSubscription;
  canReadRestaurants: boolean;
  /** Commandes, composées par la page selon la permission. */
  controls?: ReactNode;
};

/** Fiche d'un abonnement : restaurant, état, montant et dates ; les commandes sont fournies par la page. */
export async function SubscriptionDetailView({
  subscription,
  canReadRestaurants,
  controls,
}: SubscriptionDetailViewProps) {
  const t = await getTranslations('admin.subscription');
  const list = await getTranslations('admin.subscriptions');
  const format = await getFormatter();
  const locale = await getLocale();
  const day = (value: string | null) =>
    value ? format.dateTime(new Date(value), { dateStyle: 'long', timeZone: 'UTC' }) : t('none');
  const name =
    subscription.restaurants?.name ??
    list('unknownRestaurant', { reference: subscription.restaurant_id.slice(0, 8) });

  const rows: [string, ReactNode][] = [
    [
      t('restaurant'),
      canReadRestaurants ? (
        <Link
          key="restaurant"
          href={`/admin/restaurants/${subscription.restaurant_id}`}
          className="font-bold text-green-700 underline"
        >
          {name}
        </Link>
      ) : (
        name
      ),
    ],
    [t('status'), <SubscriptionBadge key="status" status={subscription.status} />],
    [
      t('amount'),
      subscription.amount_minor !== null && subscription.currency_code && subscription.currencies
        ? formatMinorAmount(
            subscription.amount_minor,
            subscription.currency_code,
            subscription.currencies.decimals,
            locale,
          )
        : t('none'),
    ],
    [t('started'), day(subscription.started_at)],
    [t('expires'), day(subscription.expires_at)],
    [t('lastPayment'), day(subscription.last_payment_at)],
  ];

  return (
    <main className="py-8">
      <Container className="flex max-w-2xl flex-col gap-6">
        <BackLink href="/admin/subscriptions">{t('back')}</BackLink>
        <Heading level={1}>{t('title')}</Heading>
        <Facts rows={rows} />
        {controls ? (
          <section className="flex flex-col gap-3">
            <Heading level={2}>{t('actions')}</Heading>
            {controls}
          </section>
        ) : null}
      </Container>
    </main>
  );
}
