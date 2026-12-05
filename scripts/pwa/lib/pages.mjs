/**
 * Lecture des pages pré-rendues pour construire le service worker (scripts/pwa/build-sw.mjs). Fonctions testées par
 * src/features/offline/__tests__/build-pages.test.ts.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Chemin, sans extension (« .html », « .meta »), d'une page pré-rendue dans « .next/server », ou null.
 *
 * « next build » seul range ses pages dans « app ». Avec un adaptateur de Next, ce qui est le cas chez Vercel, il les range
 * dans « route-cache/APP_PAGE/<empreinte de la route>/$/ ». L'empreinte n'est pas recalculée : les dossiers sont parcourus.
 */
export function prerenderedBase(serverDir, pathname) {
  const segments = pathname.split('/').filter(Boolean);
  const usual = join(serverDir, 'app', ...segments);
  if (existsSync(`${usual}.html`)) return usual;

  const cache = join(serverDir, 'route-cache', 'APP_PAGE');
  if (!existsSync(cache)) return null;
  for (const owner of readdirSync(cache)) {
    const candidate = join(cache, owner, '$', ...segments);
    if (existsSync(`${candidate}.html`)) return candidate;
  }
  return null;
}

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
