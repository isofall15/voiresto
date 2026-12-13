import type { Metadata } from 'next';
import { LegalDocument } from '@/features/legal/components/LegalDocument';
import { legalSeo } from '@/features/seo/services/page-seo';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

// Page statique (un pré-rendu par langue de la liste blanche) : toute autre valeur répond 404.
export const dynamicParams = false;

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  return isSupportedLocale(locale) ? legalSeo(locale, 'legalNotice') : {};
}

export default async function LegalNoticePage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <LegalDocument document="legalNotice" locale={locale} />;
}
