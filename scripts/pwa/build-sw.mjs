#!/usr/bin/env node
/**
 * Construit le service worker (public/sw.js) APRÈS « next build » (script « build » de package.json). Voir
 * docs/runbooks/pwa.md.
 *
 * La liste des fichiers gardés dès l'installation est volontairement courte : la page hors connexion de chaque langue, les
 * fichiers qu'elle charge, et l'icône de l'application. Le reste est gardé au fil des visites (src/app/sw.ts).
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import nextEnv from '@next/env';
import { build } from 'esbuild';
import { assetsOf, isRendered, prerenderedBase } from './lib/pages.mjs';

const root = process.cwd();
const locales = ['fr', 'en', 'es', 'pt', 'ar'];

nextEnv.loadEnvConfig(root, false);
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!supabaseUrl) throw new Error('NEXT_PUBLIC_SUPABASE_URL est absente : service worker non construit.');

const revisionOf = (content) => createHash('sha256').update(content).digest('hex').slice(0, 16);

const entries = [];
const assets = new Set();
const offlineLocales = [];
// Fichier HTML de chaque page hors connexion gardée, pour la mesure du poids plus bas.
const offlinePages = new Map();
for (const locale of locales) {
  const page = prerenderedBase(join(root, '.next', 'server'), `/${locale}/offline`);
  if (!page) throw new Error(`Page hors connexion non pré-rendue dans .next/server : /${locale}/offline`);
  // Langue désactivée par l'administration au moment de la construction : sa page n'est qu'un renvoi vers le français. La
  // garder reviendrait à enregistrer l'accueil à sa place : cette langue utilisera la page hors connexion française.
  if (!isRendered(JSON.parse(readFileSync(`${page}.meta`, 'utf8')))) continue;
  offlineLocales.push(locale);
  const html = readFileSync(`${page}.html`, 'utf8');
  offlinePages.set(`/${locale}/offline`, `${page}.html`);
  entries.push({ url: `/${locale}/offline`, revision: revisionOf(html) });
  for (const asset of assetsOf(html)) assets.add(asset);
}
if (!offlineLocales.includes('fr')) throw new Error('La page hors connexion française est absente : service worker non construit.');
// Le nom de ces fichiers change avec leur contenu : aucune révision à ajouter.
for (const asset of [...assets].sort()) entries.push({ url: asset, revision: null });
entries.push({ url: '/icons/icon-192.png', revision: revisionOf(readFileSync(join(root, 'public', 'icons', 'icon-192.png'))) });

const outfile = join(root, 'public', 'sw.js');
await build({
  entryPoints: [join(root, 'src', 'app', 'sw.ts')],
  outfile,
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
  legalComments: 'none',
  define: {
    'self.__SW_MANIFEST': JSON.stringify(entries),
    __STORAGE_ORIGIN__: JSON.stringify(new URL(supabaseUrl).origin),
    __OFFLINE_LOCALES__: JSON.stringify(offlineLocales),
    'process.env.NODE_ENV': '"production"',
  },
});

// Poids du premier téléchargement (fichiers gardés dès l'installation), compressés comme sur le réseau.
let precached = 0;
for (const { url } of entries) {
  const path = url.startsWith('/_next/')
    ? join(root, '.next', decodeURIComponent(url.slice('/_next/'.length)))
    : (offlinePages.get(url) ?? join(root, 'public', url.slice(1)));
  precached += gzipSync(readFileSync(path)).length;
}
const worker = gzipSync(readFileSync(outfile)).length;
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} Ko`;
console.log(
  `Service worker : public/sw.js (${kb(statSync(outfile).size)}, ${kb(worker)} compressé) ; ` +
    `${entries.length} fichiers gardés à l'installation, ${kb(precached)} compressés.`,
);
