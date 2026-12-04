import type { Metadata } from 'next';
import type { Locale } from '@/i18n/config';
import { languageAlternates, localizedUrl, type PublicPath } from './urls';

/**
 * Métadonnées d'une page PUBLIQUE (prompt 24) : titre, description, adresse officielle (canonique), versions par langue, aperçu
 * de partage (Open Graph et cartes Twitter) et autorisation d'indexation. Module PUR : la page fournit ses textes traduits.
 *
 * Les pages privées et d'authentification n'utilisent pas cette fonction : leurs gabarits les déclarent « noindex ».
 */

export const SITE_NAME = 'Voiresto';

/** Image de partage par défaut (src/app/opengraph-image.jpg, produite par scripts/brand/build-logo.mjs). */
export const DEFAULT_IMAGE_PATH = '/opengraph-image.jpg';
export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;
export const SHARE_IMAGE_TYPE = 'image/jpeg';

/** Codes de langue du protocole Open Graph (langue_PAYS). */
const OPEN_GRAPH_LOCALES: Record<Locale, string> = {
  fr: 'fr_FR',
  en: 'en_US',
  es: 'es_ES',
  pt: 'pt_PT',
  ar: 'ar_AR',
};

export type PageSeoInput = {
  origin: string;
  locale: Locale;
  /** Langues proposées au public (les langues désactivées par l'administration n'ont pas de version). */
  locales: readonly Locale[];
  path: PublicPath;
  title: string;
  description: string;
  image: { url: string; alt: string };
};

export function defaultImageUrl(origin: string): string {
  return `${origin}${DEFAULT_IMAGE_PATH}`;
}

export function pageMetadata({ origin, locale, locales, path, title, description, image }: PageSeoInput): Metadata {
  const url = localizedUrl(origin, locale, path);
  const images = [{ url: image.url, alt: image.alt, type: SHARE_IMAGE_TYPE, ...SHARE_IMAGE_SIZE }];

  return {
    title,
    description,
    alternates: { canonical: url, languages: languageAlternates(origin, locales, path) },
    robots: { index: true, follow: true },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      url,
      title,
      description,
      locale: OPEN_GRAPH_LOCALES[locale],
      alternateLocale: locales.filter((other) => other !== locale).map((other) => OPEN_GRAPH_LOCALES[other]),
      images,
    },
    twitter: { card: 'summary_large_image', title, description, images: [{ url: image.url, alt: image.alt }] },
  };
}
