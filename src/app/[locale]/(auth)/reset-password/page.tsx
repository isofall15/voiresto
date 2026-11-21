import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ResetPasswordScreen } from '@/features/auth/components/ResetPasswordScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'auth.reset' });
  return { title: t('title') };
}

// Page de réinitialisation : elle lit les cookies signés de la demande en cours (adresse, code vérifié), donc elle est rendue à
// chaque requête et jamais mise en cache. Sans demande en cours, elle propose de demander un code.
export default async function ResetPasswordPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <ResetPasswordScreen locale={locale} />;
}
