import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { VerifyEmailScreen } from '@/features/auth/components/VerifyEmailScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'auth.verify' });
  return { title: t('title') };
}

// Page de vérification : elle lit le cookie signé de la vérification en cours, donc elle est rendue à chaque requête.
export default async function VerifyEmailPage({ params }: LocaleParams) {
  await requireLocale(params);
  return <VerifyEmailScreen />;
}
