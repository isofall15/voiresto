import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SignUpScreen } from '@/features/auth/components/SignUpScreen';
import { SignUpLegalNote } from '@/features/legal/components/SignUpLegalNote';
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

// Seules les langues de la liste blanche existent pour cette page statique : toute autre valeur répond 404 sans rien générer. (Le
// gabarit de langue ne ferme plus ses paramètres depuis la phase 17 : un segment fermé ferme toute la route, y compris les fiches de
// restaurants qui doivent se produire à la demande.)
export const dynamicParams = false;

// Page d'inscription : la page ne fait qu'assembler la fonctionnalité (aucune logique métier ici).
export default async function SignUpPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <SignUpScreen locale={locale} legalNote={<SignUpLegalNote />} />;
}
