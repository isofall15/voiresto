import { defaultLocale, type Locale } from '@/i18n/config';

/**
 * Adresses publiques du référencement (prompt 24). Module PUR : toutes les adresses sont ABSOLUES et construites à partir de
 * l'adresse officielle du site (NEXT_PUBLIC_SITE_URL), jamais à partir d'un en-tête de requête.
 *
 * Les chemins sont les mêmes dans toutes les langues, précédés de la langue (« /fr/search », « /ar/search ») : le chemin d'une
 * page publique est donc écrit ici SANS la langue.
 */

export type PublicPath =
  | ''
  | '/search'
  | '/privacy'
  | '/terms'
  | '/legal-notice'
  | `/restaurants/${string}`
  | `/restaurants/${string}/menus`;

/** Clé « hreflang » de la version proposée à un visiteur dont la langue n'a pas de version. */
export const DEFAULT_ALTERNATE = 'x-default';

/** Origine du site, sans chemin ni barre finale (« https://www.voiresto.com »). */
export function siteOrigin(siteUrl: string): string {
  return new URL(siteUrl).origin;
}

export function localizedUrl(origin: string, locale: Locale, path: PublicPath): string {
  return `${origin}/${locale}${path}`;
}

/**
 * Versions d'une page dans les langues proposées au public, plus « x-default » (le français). Chaque version d'une page reçoit
 * la même liste, elle comprise : les liens entre langues sont donc réciproques.
 */
export function languageAlternates(origin: string, locales: readonly Locale[], path: PublicPath): Record<string, string> {
  const entries = locales.map((locale) => [locale, localizedUrl(origin, locale, path)] as const);
  return Object.fromEntries([...entries, [DEFAULT_ALTERNATE, localizedUrl(origin, defaultLocale, path)]]);
}
