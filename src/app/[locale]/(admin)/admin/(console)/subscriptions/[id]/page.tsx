import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { holds } from '@/features/admin/queries/held-permissions';
import { SubscriptionControls } from '@/features/admin/subscriptions/components/SubscriptionControls';
import { SubscriptionDetailView } from '@/features/admin/subscriptions/components/SubscriptionDetailView';
import { getAdminSubscription } from '@/features/admin/subscriptions/queries/list-subscriptions';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type SubscriptionPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.subscription' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Fiche d'un abonnement : « subscriptions:read_all » pour consulter, « subscriptions:manage » pour agir.
export default async function SubscriptionPage({ params }: SubscriptionPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'subscriptions:read_all');
  const { id } = await params;
  const [subscription, canManage, canReadRestaurants] = await Promise.all([
    getAdminSubscription(context.supabase, id),
    holds(context, 'subscriptions:manage'),
    holds(context, 'restaurants:read_all'),
  ]);
  if (!subscription) notFound();

  return (
    <SubscriptionDetailView
      subscription={subscription}
      canReadRestaurants={canReadRestaurants}
      controls={
        canManage ? (
          <SubscriptionControls subscriptionId={subscription.id} status={subscription.status} />
        ) : undefined
      }
    />
  );
}
