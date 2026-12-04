import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AdEditor } from '@/features/admin/advertisements/components/AdEditor';
import { AdForm } from '@/features/admin/advertisements/components/AdForm';
import { listGeoCountries } from '@/features/geography/queries/geography-reads';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.ads' });
  return { title: t('newAd'), robots: { index: false, follow: false } };
}

// Nouvelle publicité : permission « ads:manage ».
export default async function NewAdPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  await requireAdminOrRedirect(locale, 'ads:manage');
  const [t, countries] = await Promise.all([getTranslations('admin.ads'), listGeoCountries(locale)]);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <AdEditor
      title={t('newAd')}
      form={
        <AdForm
          countries={countries}
          initial={{
            advertiserName: '',
            title: '',
            targetUrl: '',
            placement: 'home_bottom',
            countryId: '',
            locale: '',
            startsOn: today,
            endsOn: today,
            status: 'draft',
          }}
        />
      }
    />
  );
}
