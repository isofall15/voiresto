import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n/config';
import {
  isCacheableImage,
  isForbiddenPath,
  isJustSaved,
  isRestaurantPagePath,
  isStaticAsset,
  isStorableResponse,
  localeOfPath,
  markAsSaved,
  offlinePathFor,
} from '../services/cache-rules';

const origin = 'https://www.voiresto.com';
const storage = 'https://projet.supabase.co';
const response = (status: number, cacheControl?: string) => ({
  status,
  headers: new Headers(cacheControl ? { 'cache-control': cacheControl } : {}),
});

describe('règles de cache du service worker', () => {
  it.each(locales)('%s : espaces privés et authentification ne sont jamais gardés', (locale) => {
    for (const segment of ['dashboard', 'dashboard/profile', 'admin', 'admin/restaurants', 'login', 'signup', 'verify-email', 'forgot-password', 'reset-password']) {
      expect(isForbiddenPath(`/${locale}/${segment}`), segment).toBe(true);
      expect(isRestaurantPagePath(`/${locale}/${segment}`), segment).toBe(false);
    }
  });

  it('API, paiements, webhooks et tâches planifiées : jamais gardés', () => {
    for (const path of ['/api', '/api/search', '/api/webhooks/payments/mock', '/api/cron/expire-subscriptions', '/api/ads']) {
      expect(isForbiddenPath(path), path).toBe(true);
      expect(isRestaurantPagePath(path), path).toBe(false);
    }
  });

  it('seules la fiche et les menus d’un restaurant sont des pages gardées', () => {
    expect(isRestaurantPagePath('/fr/restaurants/chez-awa')).toBe(true);
    expect(isRestaurantPagePath('/ar/restaurants/chez-awa/menus')).toBe(true);
    for (const path of ['/fr', '/fr/search', '/fr/restaurants', '/fr/restaurants/chez-awa/share-image', '/zz/restaurants/x', '/fr/restaurants/Chez%20Awa']) {
      expect(isRestaurantPagePath(path), path).toBe(false);
    }
    expect(isForbiddenPath('/fr/restaurants/chez-awa')).toBe(false);
  });

  it('une réponse « no-store » ou « private », ou en échec, n’est jamais gardée', () => {
    expect(isStorableResponse(response(200))).toBe(true);
    expect(isStorableResponse(response(200, 'public, max-age=0, must-revalidate'))).toBe(true);
    expect(isStorableResponse(response(200, 's-maxage=600, stale-while-revalidate'))).toBe(true);
    for (const value of ['no-store', 'private, no-store', 'Private, max-age=60', 'max-age=0, NO-STORE']) {
      expect(isStorableResponse(response(200, value)), value).toBe(false);
    }
    for (const status of [0, 206, 301, 307, 401, 404, 500]) expect(isStorableResponse(response(status)), String(status)).toBe(false);
  });

  it('fichiers de l’application : de notre origine seulement', () => {
    expect(isStaticAsset(new URL(`${origin}/_next/static/chunks/a.js`), origin)).toBe(true);
    expect(isStaticAsset(new URL('https://ailleurs.test/_next/static/chunks/a.js'), origin)).toBe(false);
    expect(isStaticAsset(new URL(`${origin}/api/search`), origin)).toBe(false);
  });

  it('images : les nôtres et les photos de notre stockage, rien d’autre', () => {
    const cached = (url: string) => isCacheableImage(new URL(url), origin, storage);
    expect(cached(`${origin}/_next/image?url=x&w=64&q=75`)).toBe(true);
    expect(cached(`${origin}/icons/icon-192.png`)).toBe(true);
    expect(cached(`${storage}/storage/v1/object/sign/restaurant-photos/a/b.webp?token=t`)).toBe(true);
    expect(cached(`${storage}/storage/v1/object/public/ad-images/a.webp`)).toBe(true);
    expect(cached(`${storage}/storage/v1/object/authenticated/restaurant-photos/a.webp`)).toBe(false);
    expect(cached(`${storage}/rest/v1/profiles`)).toBe(false);
    expect(cached('https://ailleurs.test/storage/v1/object/public/a.png')).toBe(false);
    expect(cached(`${origin}/api/ads`)).toBe(false);
  });

  it('la page hors connexion suit la langue de l’adresse, français par défaut', () => {
    expect(localeOfPath('/ar/restaurants/x')).toBe('ar');
    expect(localeOfPath('/')).toBe('fr');
    expect(offlinePathFor(localeOfPath('/pt/search'))).toBe('/pt/offline');
  });

  it('copie prise à l’instant : pas de second téléchargement ; ancienne, sans date ou horloge fausse : on retélécharge', () => {
    const now = Date.parse('Fri, 04 Dec 2026 10:00:00 GMT');
    expect(isJustSaved('Fri, 04 Dec 2026 09:59:30 GMT', now)).toBe(true);
    for (const value of ['Fri, 04 Dec 2026 09:50:00 GMT', 'Sat, 05 Dec 2026 10:00:00 GMT', 'n’importe quoi', null]) {
      expect(isJustSaved(value, now), String(value)).toBe(false);
    }
  });

  it('marque la copie enregistrée avec sa date, sans rien d’autre venu de l’en-tête', () => {
    const html = '<html><head><title>x</title></head><body></body></html>';
    expect(markAsSaved(html, 'Fri, 04 Dec 2026 10:00:00 GMT')).toContain(
      '<meta name="voiresto-saved" content="2026-12-04T10:00:00.000Z"></head>',
    );
    expect(markAsSaved(html, '"><script>alert(1)</script>')).toContain('<meta name="voiresto-saved" content=""></head>');
  });
});
