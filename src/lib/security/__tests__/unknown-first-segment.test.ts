import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n/config';
import { UNKNOWN_FIRST_SEGMENT_DESTINATION, UNKNOWN_FIRST_SEGMENT_SOURCE } from '../headers';

// Premier segment d'adresse inconnu (prompt 17) : réécriture de next.config.ts vers la page « introuvable ». Le motif est évalué avec la
// bibliothèque de Next.js elle-même (celle qui compile les réécritures), pas avec une expression écrite à la main.
const { pathToRegexp } = createRequire(import.meta.url)('next/dist/compiled/path-to-regexp') as { pathToRegexp: (source: string) => RegExp };
const pattern = pathToRegexp(UNKNOWN_FIRST_SEGMENT_SOURCE);

describe('réécriture des adresses à premier segment inconnu', () => {
  it.each(['/zz', '/zz/', '/zz/restaurants/chez-awa', '/zz/search', '/restaurants/chez-awa', '/aaaaaaaa', '/francais/search', '/fr-FR/search', '/fra'])(
    '%s : réécrite vers « introuvable » (aucune page produite, aucun cache)',
    (path) => {
      expect(pattern.test(path)).toBe(true);
    },
  );

  it.each([
    '/',
    ...locales.flatMap((locale) => [`/${locale}`, `/${locale}/search`, `/${locale}/restaurants/chez-awa/menus`, `/${locale}/dashboard`]),
    '/api/search',
    '/api',
    '/_next/static/chunk.js',
    '/icon.png',
    '/apple-icon.png',
    '/opengraph-image.jpg',
    '/robots.txt',
    '/sitemap.xml',
    '/manifest.webmanifest',
    '/.well-known/security.txt',
  ])('%s : jamais touchée (langue, API, ressources, fichiers, racine)', (path) => {
    expect(pattern.test(path)).toBe(false);
  });

  // Les fichiers rangés dans un SOUS-DOSSIER de public/ (icons/…) n'ont pas de point dans leur premier segment : la réécriture,
  // évaluée avant les fichiers, les rendait introuvables en ligne. La liste est relue dans public/ : un fichier ajouté sans y penser échoue ici.
  const publicFiles = readdirSync(join(process.cwd(), 'public'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `/${relative(join(process.cwd(), 'public'), join(entry.parentPath, entry.name)).split(sep).join('/')}`);

  it.each(publicFiles)('%s : fichier de public/, jamais réécrit vers « introuvable »', (path) => {
    expect(pattern.test(path)).toBe(false);
  });

  it.each(['/icons', '/icons/zz', '/icons/restaurants/chez-awa', '/icons/inconnu.png', '/icons/icon-512.png/search', '/icons/icon-512xpng'])(
    '%s : adresse inventée sous le dossier des icônes, toujours réécrite (aucun cache à remplir)',
    (path) => {
      expect(pattern.test(path)).toBe(true);
    },
  );

  it('la liste des segments connus vient de la configuration des langues (ajouter une langue l’ajoute ici)', () => {
    for (const locale of locales) expect(UNKNOWN_FIRST_SEGMENT_SOURCE).toContain(locale);
    expect(UNKNOWN_FIRST_SEGMENT_SOURCE).toContain('api');
    expect(UNKNOWN_FIRST_SEGMENT_SOURCE).toContain('_next');
  });

  it('la destination est la page « introuvable » de la langue par défaut (page dynamique : jamais en cache)', () => {
    expect(UNKNOWN_FIRST_SEGMENT_DESTINATION).toBe('/fr/introuvable');
  });

  it('next.config.ts applique la réécriture AVANT les fichiers, et le proxy n’y touche pas (son matcher n’a pas d’entrée générale)', () => {
    const config = readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8');
    expect(config).toMatch(/beforeFiles:\s*\[\{\s*source:\s*UNKNOWN_FIRST_SEGMENT_SOURCE,\s*destination:\s*UNKNOWN_FIRST_SEGMENT_DESTINATION\s*\}\]/);

    // Constat de la phase 17 : une entrée « tous les premiers segments inconnus » dans le matcher du proxy change le traitement des
    // requêtes d'action serveur rediffusées par redirection (409 au lieu du comportement d'origine). Le matcher reste limité.
    const proxy = readFileSync(join(process.cwd(), 'src', 'proxy.ts'), 'utf8');
    const matcher = /matcher:\s*\[([^\]]+)\]/.exec(proxy)?.[1] ?? '';
    expect(matcher).not.toContain('(?!');
    expect(matcher).not.toContain('.+');
  });
});
