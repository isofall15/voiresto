import type { MetadataRoute } from 'next';
import colors from '@/components/brand/brand-colors.json';
import { BRAND_NAME } from '@/components/brand/brand';
import { getDirection, type Locale } from '@/i18n/config';

/** Chemin du manifeste d'une langue (src/app/[locale]/manifest.webmanifest). */
export const manifestPath = (locale: Locale) => `/${locale}/manifest.webmanifest`;

/**
 * Manifeste de l'application installable (prompt 25) : un par langue, pour que la description, le sens d'écriture et la page
 * d'ouverture suivent la langue choisie. L'identifiant « / » reste commun : c'est la même application. Les couleurs viennent
 * de la charte (brand-colors.json, comparé aux jetons par un test).
 */
export function buildManifest(locale: Locale, description: string): MetadataRoute.Manifest {
  return {
    id: '/',
    name: BRAND_NAME,
    short_name: BRAND_NAME,
    description,
    lang: locale,
    dir: getDirection(locale),
    start_url: `/${locale}`,
    scope: '/',
    display: 'standalone',
    theme_color: colors.themeColor,
    background_color: colors.backgroundColor,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
