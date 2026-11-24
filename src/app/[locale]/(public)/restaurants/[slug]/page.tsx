import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { RestaurantPage } from '@/features/public-pages/components/RestaurantPage';
import { loadPublicRestaurant } from '@/features/public-pages/queries/load-public-restaurant';
import { locationText } from '@/features/public-pages/services/location-text';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale } from '@/i18n/request-locale';

// ISR : page produite à la première visite puis mise en cache, régénérée au plus tôt toutes les dix minutes (la valeur doit être un
// littéral : un test la compare à PUBLIC_REVALIDATE_SECONDS) et À LA DEMANDE par `revalidateRestaurantPages` (étiquette du
// restaurant) à chaque modification du restaurant, de ses photos, de ses menus ou de son statut. Aucune lecture de cookie ni
// d'en-tête : la page est la même pour tous.
export const revalidate = 600;

// Aucune page n'est produite au déploiement : la plateforme n'a pas encore de compteur de consultations pour désigner les restaurants
// « les plus consultés » (statistiques : prompt 21). Toutes les pages sont donc produites à la demande (la première visite attend la
// génération, les suivantes sont servies par le cache). Quand ce compteur existera, la liste des plus consultés viendra ici.
export function generateStaticParams() {
  return [];
}

type RestaurantPageParams = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: RestaurantPageParams): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isSupportedLocale(locale)) return {};
  const restaurant = await loadPublicRestaurant(slug);
  if (!restaurant) return {};

  const t = await getTranslations({ locale, namespace: 'publicPages.restaurant.meta' });
  const place = locationText(restaurant, locale);
  return {
    title: t('title', { name: restaurant.name }),
    description: place
      ? t('description', { name: restaurant.name, place })
      : t('descriptionNoPlace', { name: restaurant.name }),
  };
}

export default async function PublicRestaurantPage({ params }: RestaurantPageParams) {
  const locale = await requireLocale(params);
  const { slug } = await params;
  // Restaurant inexistant, suspendu, expiré, archivé ou non éligible : la même réponse, « introuvable » (404).
  const restaurant = await loadPublicRestaurant(slug);
  if (!restaurant) notFound();

  return <RestaurantPage restaurant={restaurant} locale={locale} />;
}
