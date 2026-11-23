import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { RestaurantDetailScreen } from '@/features/restaurants/components/RestaurantDetailScreen';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale, type LocaleParams } from '@/i18n/request-locale';

type RestaurantPageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!isSupportedLocale(locale)) return {};
  const t = await getTranslations({ locale, namespace: 'manageRestaurants.detail' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Fiche d'un restaurant du restaurateur : privée, rendue à chaque requête. La garde (authentification, puis propriété du
// restaurant : un restaurant inexistant ou d'un autre répond « introuvable ») est dans la lecture de la fonctionnalité.
export default async function RestaurantPage({ params }: RestaurantPageProps) {
  const locale = await requireLocale(params);
  const { id } = await params;
  return <RestaurantDetailScreen locale={locale} restaurantId={id} />;
}
