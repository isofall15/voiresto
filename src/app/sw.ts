/// <reference lib="webworker" />
// Service worker (prompt 25). Construit APRÈS « next build » par scripts/pwa/build-sw.mjs (public/sw.js), qui y inscrit la
// liste des fichiers gardés dès l'installation. Aucune logique métier ici : les règles sont dans
// src/features/offline/services/cache-rules.ts. Imports relatifs uniquement (esbuild). Voir docs/runbooks/pwa.md.
import {
  CacheFirst,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
  Serwist,
  StaleWhileRevalidate,
  type PrecacheEntry,
  type SerwistPlugin,
} from 'serwist';
import {
  IMAGES_CACHE,
  IMAGES_MAX_AGE_SECONDS,
  MAX_CACHED_IMAGES,
  MAX_CACHED_PAGES,
  MAX_PHOTOS_PER_PAGE,
  PAGE_NETWORK_TIMEOUT_SECONDS,
  PAGES_CACHE,
  PAGES_MAX_AGE_SECONDS,
  STATIC_CACHE,
  isCacheableImage,
  isForbiddenPath,
  isJustSaved,
  isRestaurantPagePath,
  isStaticAsset,
  isStorableResponse,
  localeOfPath,
  markAsSaved,
  offlineLocaleFor,
  offlinePathFor,
} from '../features/offline/services/cache-rules';
import type { ServiceWorkerMessage } from '../features/offline/services/sw-messages';
import { locales } from '../i18n/config';

declare const self: ServiceWorkerGlobalScope & { __SW_MANIFEST: (PrecacheEntry | string)[] };
/** Origine du stockage des photos, inscrite à la construction. */
declare const __STORAGE_ORIGIN__: string;
/** Langues dont la page hors connexion est gardée (les langues actives à la construction). */
declare const __OFFLINE_LOCALES__: string[];

const onlyStorable: SerwistPlugin = {
  cacheWillUpdate: async ({ response }) => (isStorableResponse(response) ? response : null),
};

/** Une page servie depuis le cache le dit : la page affiche « Données enregistrées » et la date de la copie. */
const sayItIsSaved: SerwistPlugin = {
  cachedResponseWillBeUsed: async ({ cachedResponse }) => {
    if (!cachedResponse) return cachedResponse;
    const html = markAsSaved(await cachedResponse.text(), cachedResponse.headers.get('date') ?? '');
    const headers = new Headers(cachedResponse.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(html, { status: cachedResponse.status, headers });
  },
};

const pages = new NetworkFirst({
  cacheName: PAGES_CACHE,
  networkTimeoutSeconds: PAGE_NETWORK_TIMEOUT_SECONDS,
  matchOptions: { ignoreSearch: true, ignoreVary: true },
  plugins: [
    onlyStorable,
    sayItIsSaved,
    new ExpirationPlugin({ maxEntries: MAX_CACHED_PAGES, maxAgeSeconds: PAGES_MAX_AGE_SECONDS }),
  ],
});

const images = new CacheFirst({
  cacheName: IMAGES_CACHE,
  matchOptions: { ignoreVary: true },
  plugins: [
    {
      // Les photos du stockage sont demandées en mode « CORS » : une réponse opaque occuperait des mégaoctets de quota.
      requestWillFetch: async ({ request }) =>
        new URL(request.url).origin === self.location.origin
          ? request
          : new Request(request.url, { mode: 'cors', credentials: 'omit' }),
      // Rien de ce qu'affiche un espace privé n'est gardé, photos comprises.
      cacheWillUpdate: async ({ response, event }) => {
        const clientId = (event as FetchEvent | undefined)?.clientId;
        const client = clientId ? await self.clients.get(clientId) : undefined;
        if (client && isForbiddenPath(new URL(client.url).pathname)) return null;
        return isStorableResponse(response) ? response : null;
      },
    },
    new ExpirationPlugin({ maxEntries: MAX_CACHED_IMAGES, maxAgeSeconds: IMAGES_MAX_AGE_SECONDS, maxAgeFrom: 'last-used' }),
  ],
});

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  // La nouvelle version attend que la personne appuie sur « Mettre à jour » : rien n'est rechargé sous ses doigts.
  skipWaiting: false,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      matcher: ({ request, url, sameOrigin }) =>
        request.mode === 'navigate' && sameOrigin && isRestaurantPagePath(url.pathname),
      handler: pages,
    },
    // Toute autre page : le réseau seul (rien n'est gardé), avec la page hors connexion en repli.
    { matcher: ({ request }) => request.mode === 'navigate', handler: new NetworkOnly() },
    {
      matcher: ({ url }) => isStaticAsset(url, self.location.origin),
      handler: new StaleWhileRevalidate({
        cacheName: STATIC_CACHE,
        plugins: [onlyStorable, new ExpirationPlugin({ maxEntries: 150, maxAgeFrom: 'last-used' })],
      }),
    },
    {
      matcher: ({ request, url }) =>
        request.destination === 'image' && isCacheableImage(url, self.location.origin, __STORAGE_ORIGIN__),
      handler: images,
    },
  ],
  fallbacks: {
    entries: locales.map((locale) => ({
      url: offlinePathFor(offlineLocaleFor(locale, __OFFLINE_LOCALES__)),
      matcher: ({ request }: { request: Request }) =>
        request.mode === 'navigate' && localeOfPath(new URL(request.url).pathname) === locale,
    })),
  },
});

/** Garde une page de restaurant à la demande de la page ouverte, puis ses photos : rien de déjà gardé n'est retéléchargé. */
async function keep(event: ExtendableMessageEvent, url: URL, photos: string[]): Promise<void> {
  const options = { ignoreSearch: true, ignoreVary: true };
  const copy = await (await caches.open(PAGES_CACHE)).match(url, options);
  if (!copy || !isJustSaved(copy.headers.get('date'), Date.now())) {
    const [, done] = pages.handleAll({ event, request: new Request(url, { headers: { accept: 'text/html' } }) });
    await done;
  }
  for (const photo of photos.slice(0, MAX_PHOTOS_PER_PAGE)) {
    const target = new URL(photo, self.location.origin);
    if (!isCacheableImage(target, self.location.origin, __STORAGE_ORIGIN__)) continue;
    // « accept » : l'optimiseur d'images répond au format léger, comme à la page.
    const request = new Request(target, { headers: { accept: 'image/avif,image/webp,image/*' } });
    const [, done] = images.handleAll({ event, request });
    await done;
  }
}

self.addEventListener('message', (event) => {
  const message = event.data as ServiceWorkerMessage | undefined;
  if (message?.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }
  if (message?.type === 'CACHE_PAGE') {
    const url = new URL(message.url, self.location.origin);
    if (url.origin !== self.location.origin || !isRestaurantPagePath(url.pathname)) return;
    event.waitUntil(keep(event, url, message.photos).catch(() => undefined));
  }
});

serwist.addEventListeners();
