import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { OfflinePage } from '@/features/offline/components/OfflinePage';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// Page hors connexion (prompt 25) : statique, gardée par le service worker dès l'installation.
export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'pwa.page' });
  return { title: t('metaTitle') };
}

export default async function Page({ params }: LocaleParams) {
  await requireLocale(params);
  return <OfflinePage />;
}
