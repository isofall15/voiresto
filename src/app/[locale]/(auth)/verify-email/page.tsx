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

type VerifyEmailPageProps = LocaleParams & { searchParams: Promise<{ from?: string | string[] }> };

// Page de vérification : elle lit le cookie signé de la vérification en cours, donc elle est rendue à chaque requête. Le
// paramètre « from=login » (valeur comparée à une constante, jamais recopiée) indique qu'on arrive de la connexion.
export default async function VerifyEmailPage({ params, searchParams }: VerifyEmailPageProps) {
  await requireLocale(params);
  const { from } = await searchParams;
  return <VerifyEmailScreen fromLogin={from === 'login'} />;
}
