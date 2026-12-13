import 'server-only';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LEGAL_PATHS, type LegalDocumentId } from '@/features/legal/documents';
import type { PublicRestaurantSnapshot } from '@/features/public-pages/types/public-pages';
import { locationText } from '@/features/public-pages/services/location-text';
import type { Locale } from '@/i18n/config';
import { clientEnv } from '@/lib/env/client';
import { getEnabledLocales } from '@/lib/platform/public-settings';
import { defaultImageUrl, pageMetadata } from './metadata';
import { restaurantImageUrl, sharePhoto } from './restaurant-images';
import { siteOrigin } from './urls';

/**
 * Métadonnées des quatre pages publiques (prompt 24). Aucune lecture de cookie ni d'en-tête : les pages restent statiques ou
 * ISR. Les pages de src/app ne font qu'appeler ces fonctions.
 */

export function publicOrigin(): string {
  return siteOrigin(clientEnv.NEXT_PUBLIC_SITE_URL);
}

export async function homeSeo(locale: Locale): Promise<Metadata> {
  return staticPageSeo(locale, 'home', '');
}

export async function searchSeo(locale: Locale): Promise<Metadata> {
  return staticPageSeo(locale, 'search', '/search');
}

/** Métadonnées d'une page légale : titre et description traduits, adresse canonique et variantes de langue. */
export async function legalSeo(locale: Locale, document: LegalDocumentId): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: `legal.${document}` });
  const images = await getTranslations({ locale, namespace: 'seo' });
  const origin = publicOrigin();
  return pageMetadata({
    origin,
    locale,
    locales: await getEnabledLocales(),
    path: LEGAL_PATHS[document],
    title: t('title'),
    description: t('description'),
    image: { url: defaultImageUrl(origin), alt: images('imageAlt') },
  });
}

async function staticPageSeo(locale: Locale, page: 'home' | 'search', path: '' | '/search'): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'seo' });
  const origin = publicOrigin();
  return pageMetadata({
    origin,
    locale,
    locales: await getEnabledLocales(),
    path,
    title: t(`${page}.title`),
    description: t(`${page}.description`),
    image: { url: defaultImageUrl(origin), alt: t('imageAlt') },
  });
}

export async function restaurantSeo(locale: Locale, restaurant: PublicRestaurantSnapshot): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'publicPages.restaurant.meta' });
  const place = locationText(restaurant, locale);
  return restaurantPageSeo(locale, restaurant, {
    path: `/restaurants/${restaurant.slug}`,
    title: t('title', { name: restaurant.name }),
    description: place ? t('description', { name: restaurant.name, place }) : t('descriptionNoPlace', { name: restaurant.name }),
  });
}

export async function menusSeo(locale: Locale, restaurant: PublicRestaurantSnapshot): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'publicPages.restaurant.menusPage.meta' });
  return restaurantPageSeo(locale, restaurant, {
    path: `/restaurants/${restaurant.slug}/menus`,
    title: t('title', { name: restaurant.name }),
    description: t('description', { name: restaurant.name }),
  });
}

async function restaurantPageSeo(
  locale: Locale,
  restaurant: PublicRestaurantSnapshot,
  page: { path: `/restaurants/${string}`; title: string; description: string },
): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: 'seo' });
  const origin = publicOrigin();
  const photo = sharePhoto(restaurant);
  return pageMetadata({
    ...page,
    origin,
    locale,
    locales: await getEnabledLocales(),
    image: {
      url: restaurantImageUrl(origin, restaurant),
      alt: photo ? t('restaurantImageAlt', { name: restaurant.name }) : t('imageAlt'),
    },
  });
}
