import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CountryList } from '@/features/admin/geography/components/CountryList';
import { listAdminCountries } from '@/features/admin/geography/queries/get-geography';
import { holds } from '@/features/admin/queries/held-permissions';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.geography' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Pays et zones : permission « geography:manage ».
export default async function GeographyPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'geography:manage');
  const [countries, canAttachLocalities] = await Promise.all([
    listAdminCountries(context.supabase, locale),
    holds(context, 'restaurants:moderate'),
  ]);

  return <CountryList countries={countries} canAttachLocalities={canAttachLocalities} />;
}
