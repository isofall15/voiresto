import type { MetadataRoute } from 'next';
import type { Locale } from '@/i18n/config';
import { languageAlternates, localizedUrl, type PublicPath } from './urls';

/**
 * Plan de site (prompt 24). Module PUR : la liste des restaurants éligibles est lue ailleurs (queries/load-sitemap.ts).
 *
 * Chaque page publique figure une fois par langue proposée, avec la liste de ses versions. Le protocole limite un fichier à
 * 50 000 adresses ; la plateforme découpe bien plus tôt (500 restaurants, soit environ 5 000 adresses) pour que chaque fichier
 * reste léger à produire et à servir.
 */

export const SITEMAP_URL_LIMIT = 50_000;
export const SITEMAP_RESTAURANTS_PER_FILE = 500;

export type SitemapRestaurant = { slug: string; lastModified: string };

/** Nombre de fichiers : au moins un (les pages fixes y sont). */
export function sitemapFileCount(total: number, perFile: number = SITEMAP_RESTAURANTS_PER_FILE): number {
  return Math.max(1, Math.ceil(total / perFile));
}

export function sitemapFileUrl(origin: string, id: number): string {
  return `${origin}/sitemap/${id}.xml`;
}

type SitemapInput = {
  origin: string;
  locales: readonly Locale[];
  restaurants: readonly SitemapRestaurant[];
  /** Les pages fixes (accueil, recherche) ne figurent que dans le premier fichier. */
  includeStaticPages: boolean;
};

export function sitemapEntries({ origin, locales, restaurants, includeStaticPages }: SitemapInput): MetadataRoute.Sitemap {
  const pages: { path: PublicPath; lastModified?: string }[] = [
    ...(includeStaticPages ? [{ path: '' as const }, { path: '/search' as const }] : []),
    ...restaurants.flatMap(({ slug, lastModified }) => [
      { path: `/restaurants/${slug}` as const, lastModified },
      { path: `/restaurants/${slug}/menus` as const, lastModified },
    ]),
  ];

  return pages.flatMap(({ path, lastModified }) => {
    const languages = languageAlternates(origin, locales, path);
    return locales.map((locale) => ({
      url: localizedUrl(origin, locale, path),
      ...(lastModified ? { lastModified } : {}),
      alternates: { languages },
    }));
  });
}
