import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { RestaurantMenusPage } from '@/features/public-pages/components/RestaurantMenusPage';
import { loadPublicRestaurant } from '@/features/public-pages/queries/load-public-restaurant';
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

  const t = await getTranslations({ locale, namespace: 'publicPages.restaurant.menusPage.meta' });
  return {
    title: t('title', { name: restaurant.name }),
    description: t('description', { name: restaurant.name }),
  };
}

export default async function PublicRestaurantMenusPage({ params }: MenusPageParams) {
  const locale = await requireLocale(params);
  const { slug } = await params;
  const restaurant = await loadPublicRestaurant(slug);
  if (!restaurant) notFound();

  return <RestaurantMenusPage restaurant={restaurant} locale={locale} />;
}
