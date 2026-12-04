import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AdList } from '@/features/admin/advertisements/components/AdList';
import { listAds } from '@/features/admin/advertisements/queries/get-ads';
import { pageNumber, type SearchParams } from '@/features/admin/schemas/list-params';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type AdsPageProps = LocaleParams & { searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.ads' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Publicités : permission « ads:manage ».
export default async function AdsPage({ params, searchParams }: AdsPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'ads:manage');
  return <AdList result={await listAds(context.supabase, pageNumber(await searchParams))} />;
}
