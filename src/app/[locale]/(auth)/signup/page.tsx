import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SignUpScreen } from '@/features/auth/components/SignUpScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'auth.signup' });
  return { title: t('title') };
}

// La liste des indicatifs vient de la base : la page est statique et régénérée toutes les heures (sans cookie, donc en cache).
export const revalidate = 3600;

// Page d'inscription : la page ne fait qu'assembler la fonctionnalité (aucune logique métier ici).
export default async function SignUpPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <SignUpScreen locale={locale} />;
}
