import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SponsoredView } from '@/features/admin/sponsored/components/SponsoredView';
import { candidateQuery, findCandidates } from '@/features/admin/sponsored/queries/find-candidates';
import { listSponsorships } from '@/features/admin/sponsored/queries/list-sponsorships';
import { first, pageNumber, type SearchParams } from '@/features/admin/schemas/list-params';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type SponsoredPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.sponsored' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Mises en avant : permission « ads:manage ».
export default async function SponsoredPage({ params, searchParams }: SponsoredPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'ads:manage');
  const query = await searchParams;
  const typed = first(query, 'q').slice(0, 100);
  const name = candidateQuery(typed);
  const [result, candidates] = await Promise.all([
    listSponsorships(context.supabase, pageNumber(query)),
    name ? findCandidates(context.supabase, name) : Promise.resolve(null),
  ]);
  return <SponsoredView locale={locale} result={result} typed={typed} candidates={candidates} />;
}
