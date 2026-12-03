import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ModerationQueue } from '@/features/admin/moderation/components/ModerationQueue';
import { listQueue } from '@/features/admin/moderation/queries/list-queue';
import { parseQueueFilters } from '@/features/admin/moderation/schemas/queue';
import { holds } from '@/features/admin/queries/held-permissions';
import type { SearchParams } from '@/features/admin/schemas/list-params';
import { listGeoCountries } from '@/features/geography/queries/geography-reads';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type ModerationPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.moderation' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Modération : permission « restaurants:moderate » ; 20 éléments par page.
export default async function ModerationPage({ params, searchParams }: ModerationPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'restaurants:moderate');
  const filters = parseQueueFilters(await searchParams);
  const [result, countries, canReadRestaurants, canSuspend] = await Promise.all([
    listQueue(context.supabase, filters),
    listGeoCountries(locale),
    holds(context, 'restaurants:read_all'),
    holds(context, 'restaurants:suspend'),
  ]);

  return (
    <ModerationQueue
      locale={locale}
      filters={filters}
      result={result}
      countries={countries}
      canReadRestaurants={canReadRestaurants}
      canSuspend={canSuspend}
    />
  );
}
