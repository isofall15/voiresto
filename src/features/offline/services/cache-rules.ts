import { locales } from '../../../i18n/config';
import { AUTH_ROUTE_SEGMENTS, PRIVATE_SEGMENTS } from '../../../lib/security/headers';

/**
 * Règles de cache du service worker (prompt 25, docs/runbooks/pwa.md). Fonctions PURES, partagées par le service worker
 * (src/app/sw.ts), le script de construction et les tests. Imports relatifs uniquement : esbuild ne connaît pas les alias.
 *
 * Principe : liste BLANCHE. Seul ce qui est reconnu ici est gardé ; tout le reste va au réseau sans rien conserver.
 */

export const PAGES_CACHE = 'voiresto-pages';
export const IMAGES_CACHE = 'voiresto-images';
export const STATIC_CACHE = 'voiresto-static';

/** Vingt restaurants consultés au plus, chacun avec sa fiche et ses menus. */
export const MAX_RECENT_RESTAURANTS = 20;
export const MAX_CACHED_PAGES = MAX_RECENT_RESTAURANTS * 2;
export const MAX_CACHED_IMAGES = 60;
export const PAGES_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
export const IMAGES_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
/** Au-delà de ce délai, la copie enregistrée d'une page déjà consultée est servie (connexion lente). */
export const PAGE_NETWORK_TIMEOUT_SECONDS = 4;

/** Photos d'une page de restaurant gardées au plus à la demande. */
export const MAX_PHOTOS_PER_PAGE = 12;
const JUST_SAVED_MILLISECONDS = 60_000;

/**
 * La copie vient-elle d'être prise (page chargée à travers le service worker) ? Alors pas de second téléchargement. Une date
 * absente, illisible ou une horloge du téléphone mal réglée : on retélécharge.
 */
export function isJustSaved(dateHeader: string | null, now: number): boolean {
  return Math.abs(now - Date.parse(dateHeader ?? '')) < JUST_SAVED_MILLISECONDS;
}

/** Marque ajoutée à une page servie depuis la copie enregistrée : la page affiche alors « Données enregistrées ». */
export const SAVED_META_NAME = 'voiresto-saved';

const localePattern = locales.join('|');
const forbiddenPage = new RegExp(`^/(?:${localePattern})/(?:${[...PRIVATE_SEGMENTS, ...AUTH_ROUTE_SEGMENTS].join('|')})(?:/|$)`);
const restaurantPage = new RegExp(`^/(?:${localePattern})/restaurants/[a-z0-9]+(?:-[a-z0-9]+)*(?:/menus)?/?$`);

/** Routes d'API (paiements, webhooks, tâches, recherche), espaces privés et authentification : JAMAIS gardés. */
export function isForbiddenPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/') || forbiddenPage.test(pathname);
}

/** Fiche ou menus publics d'un restaurant : les seules pages gardées pour être relues hors connexion. */
export function isRestaurantPagePath(pathname: string): boolean {
  return restaurantPage.test(pathname);
}

/** Fichiers de l'application dont le nom change avec le contenu. */
export function isStaticAsset(url: URL, origin: string): boolean {
  return url.origin === origin && url.pathname.startsWith('/_next/static/');
}

/** Images de l'application (optimiseur, icônes) et photos du stockage de notre projet Supabase. */
export function isCacheableImage(url: URL, origin: string, storageOrigin: string): boolean {
  if (url.origin === origin) return url.pathname === '/_next/image' || url.pathname.startsWith('/icons/');
  return url.origin === storageOrigin && /^\/storage\/v1\/object\/(?:public|sign)\//.test(url.pathname);
}

/**
 * Une réponse n'est gardée que si elle est réussie et que le serveur ne l'interdit pas : « no-store » et « private » sont
 * respectés.
 */
export function isStorableResponse(response: { status: number; headers: { get(name: string): string | null } }): boolean {
  if (response.status !== 200) return false;
  return !/\b(?:no-store|private)\b/i.test(response.headers.get('cache-control') ?? '');
}

/** Langue d'une adresse de l'application ; « fr » si elle n'en porte pas. */
export function localeOfPath(pathname: string): (typeof locales)[number] {
  const segment = pathname.split('/')[1];
  return locales.find((locale) => locale === segment) ?? 'fr';
}

/** Langue de la page hors connexion à servir : celle de l'adresse si sa page est gardée, sinon le français. */
export function offlineLocaleFor(locale: string, kept: readonly string[]): string {
  return kept.includes(locale) ? locale : 'fr';
}

export function offlinePathFor(locale: string): string {
  return `/${locale}/offline`;
}

/** Insère la marque « copie enregistrée » (avec la date de la copie) dans l'en-tête d'une page. */
export function markAsSaved(html: string, savedAt: string): string {
  const date = new Date(savedAt);
  const value = Number.isNaN(date.getTime()) ? '' : date.toISOString();
  return html.replace('</head>', `<meta name="${SAVED_META_NAME}" content="${value}"></head>`);
}
