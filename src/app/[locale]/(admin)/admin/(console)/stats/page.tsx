import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { SearchParams } from '@/features/admin/schemas/list-params';
import { StatisticsView } from '@/features/admin/stats/components/StatisticsView';
import { getStatistics } from '@/features/admin/stats/queries/get-statistics';
import { parsePeriod } from '@/features/admin/stats/schemas/period';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type StatsPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.stats' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Statistiques : permission « stats:read », vérifiée AVANT toute lecture, y compris d'un chiffre gardé en mémoire.
export default async function StatsPage({ params, searchParams }: StatsPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'stats:read');
  const period = parsePeriod(await searchParams);
  const statistics = await getStatistics(context.supabase, period);

  return <StatisticsView locale={locale} period={period} statistics={statistics} />;
}
