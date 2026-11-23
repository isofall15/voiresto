import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NewRestaurantScreen } from '@/features/restaurants/components/NewRestaurantScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'manageRestaurants.wizard' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Page « Nouveau restaurant » : privée, rendue à chaque requête. La garde d'authentification est dans les lectures de la
// fonctionnalité (brouillon), appelées avant tout affichage ; le gabarit de l'espace privé la rappelle.
export default async function NewRestaurantPage({ params }: LocaleParams) {
  const locale = await requireLocale(params);
  return <NewRestaurantScreen locale={locale} />;
}
