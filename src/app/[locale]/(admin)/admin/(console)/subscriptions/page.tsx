import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ExportButton } from '@/features/admin/components/ExportButton';
import { holds } from '@/features/admin/queries/held-permissions';
import { queryOf, type SearchParams } from '@/features/admin/schemas/list-params';
import { exportSubscriptionsAction } from '@/features/admin/subscriptions/actions/export-subscriptions';
import { SubscriptionList } from '@/features/admin/subscriptions/components/SubscriptionList';
import { listAdminSubscriptions } from '@/features/admin/subscriptions/queries/list-subscriptions';
import { parseSubscriptionFilters } from '@/features/admin/subscriptions/schemas/subscription-filters';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type SubscriptionsPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.subscriptions' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Abonnements : permission « subscriptions:read_all » ; filtres validés, 20 par page.
export default async function SubscriptionsPage({ params, searchParams }: SubscriptionsPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'subscriptions:read_all');
  const filters = parseSubscriptionFilters(await searchParams);
  const [result, canExport] = await Promise.all([
    listAdminSubscriptions(context.supabase, filters),
    holds(context, 'exports:create'),
  ]);
  const { status, from, to } = filters;

  return (
    <SubscriptionList
      filters={filters}
      result={result}
      exportControl={
        canExport ? (
          <ExportButton
            run={exportSubscriptionsAction.bind(null, { locale, query: queryOf({ status, from, to }) })}
          />
        ) : undefined
      }
    />
  );
}
