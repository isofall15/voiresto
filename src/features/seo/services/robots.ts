import type { MetadataRoute } from 'next';
import { locales } from '@/i18n/config';
import { AUTH_ROUTE_SEGMENTS, PRIVATE_SEGMENTS } from '@/lib/security/headers';
import { sitemapFileUrl } from './sitemap';

/**
 * Consignes aux robots (prompt 24). Module PUR. Les pages publiques sont autorisées ; les routes d'API, les espaces privés, les
 * pages d'authentification et la page de démonstration sont interdits, dans les cinq langues (une langue désactivée comprise).
 * Ces consignes ne protègent rien : l'accès est contrôlé par les gardes du serveur.
 */
export function disallowedPaths(): string[] {
  const segments = [...PRIVATE_SEGMENTS, ...AUTH_ROUTE_SEGMENTS, 'design-system'];
  return ['/api/', ...locales.flatMap((locale) => segments.map((segment) => `/${locale}/${segment}`))];
}

export function robotsRules(origin: string, sitemapIds: readonly number[]): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: disallowedPaths() }],
    sitemap: sitemapIds.map((id) => sitemapFileUrl(origin, id)),
  };
}
