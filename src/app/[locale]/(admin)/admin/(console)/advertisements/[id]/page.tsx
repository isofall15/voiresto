import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { AdEditor } from '@/features/admin/advertisements/components/AdEditor';
import { AdForm } from '@/features/admin/advertisements/components/AdForm';
import { AdImageUpload } from '@/features/admin/advertisements/components/AdImageUpload';
import { getAd } from '@/features/admin/advertisements/queries/get-ads';
import { periodDays } from '@/features/admin/advertisements/services/ad-rules';
import { listGeoCountries } from '@/features/geography/queries/geography-reads';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';
import { requireAdminOrRedirect } from '@/lib/security/admin-page-guard';

type AdPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'admin.ads' });
  return { title: t('editLabel'), robots: { index: false, follow: false } };
}

// Fiche d'une publicité : permission « ads:manage ».
export default async function AdPage({ params }: AdPageProps) {
  const locale = await requireLocale(params);
  const context = await requireAdminOrRedirect(locale, 'ads:manage');
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const found = await getAd(context.supabase, id);
  if (!found) notFound();
  const { ad, imageUrl } = found;
  const countries = await listGeoCountries(locale);

  return (
    <AdEditor
      title={ad.title}
      image={{
        url: imageUrl,
        alt: ad.advertiserName,
        upload: <AdImageUpload adId={ad.id} hasImage={ad.imagePath !== null} />,
      }}
      form={
        <AdForm
          adId={ad.id}
          countries={countries}
          initial={{
            advertiserName: ad.advertiserName,
            title: ad.title,
            targetUrl: ad.targetUrl,
            placement: ad.placement,
            countryId: ad.countryId ?? '',
            locale: ad.locale ?? '',
            ...periodDays(ad.startsAt, ad.endsAt),
            status: ad.status,
          }}
        />
      }
    />
  );
}
