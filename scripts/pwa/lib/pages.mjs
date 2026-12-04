/**
 * Lecture des pages pré-rendues pour construire le service worker (scripts/pwa/build-sw.mjs). Fonctions pures, testées par
 * src/features/offline/__tests__/build-pages.test.ts.
 */

/** Vrai si la page pré-rendue est une vraie page (et non un renvoi) : « status » absent ou 200 dans son fichier « .meta ». */
export function isRendered(meta) {
  return (meta.status ?? 200) === 200;
}

/**
 * Adresses des fichiers de l'application citées par une page (scripts, styles, images du bâti). Les scripts « noModule »
 * sont écartés : seuls les très vieux navigateurs les chargent, et ceux-là n'ont pas de service worker.
 */
export function assetsOf(html) {
  const modern = html.replace(/<script\b[^>]*\snoModule\b[^>]*>/gi, '');
  const found = new Set();
  for (const [match] of modern.matchAll(/\/_next\/static\/[^"'\s\)<>]+?\.(?:js|css|woff2|webp|png|svg|avif)/g)) {
    found.add(match);
  }
  return [...found];
}
