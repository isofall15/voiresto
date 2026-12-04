import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SavedCopy } from '@/features/offline/components/SavedCopy';
import { RestaurantMenusPage } from '@/features/public-pages/components/RestaurantMenusPage';
import { loadPublicRestaurant } from '@/features/public-pages/queries/load-public-restaurant';
import { locationText } from '@/features/public-pages/services/location-text';
import { menusSeo } from '@/features/seo/services/page-seo';
import { isSupportedLocale } from '@/i18n/config';
import { requireLocale } from '@/i18n/request-locale';

// Même régime que la page du restaurant (ISR, dix minutes, invalidation à la demande par l'étiquette du restaurant) ; voir
// restaurants/[slug]/page.tsx. La valeur doit être un littéral.
export const revalidate = 600;

export function generateStaticParams() {
  return [];
}

type MenusPageParams = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: MenusPageParams): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isSupportedLocale(locale)) return {};
  const restaurant = await loadPublicRestaurant(slug);
  if (!restaurant) return {};

  return menusSeo(locale, restaurant);
}

export default async function PublicRestaurantMenusPage({ params }: MenusPageParams) {
  const locale = await requireLocale(params);
  const { slug } = await params;
  const restaurant = await loadPublicRestaurant(slug);
  if (!restaurant) notFound();

  return (
    <>
      <SavedCopy
        slug={restaurant.slug}
        name={restaurant.name}
        place={locationText(restaurant, locale)}
        locale={locale}
        kind="menus"
      />
      <RestaurantMenusPage restaurant={restaurant} locale={locale} />
    </>
  );
}
