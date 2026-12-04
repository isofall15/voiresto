import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { collectBrandFiles, findBrandLeaks, root } from './helpers';

// Ce test vérifie la sortie du build : il s'exécute APRÈS « npm run build »
// (script « test:build-output », étape finale de « npm run check » et de l'intégration continue).
// Il est exclu de « npm test », qui s'exécute avant le build.
describe('sortie du build (.next)', () => {
  const buildDir = join(root, '.next');

  it('existe : exécuter « npm run build » avant ce test', () => {
    expect(existsSync(join(buildDir, 'BUILD_ID'))).toBe(true);
  });

  it("ne contient ni l'image de la charte ni les fichiers sources du logo", () => {
    const brandFiles = collectBrandFiles();
    expect(brandFiles.length).toBeGreaterThan(1);

    expect(findBrandLeaks(buildDir, brandFiles)).toEqual([]);
  });
});

// Application installable (prompt 25) : le service worker et ce qu'il garde dès l'installation restent petits, et ne
// contiennent aucune page privée ni aucune route d'API.
describe('sortie du build : service worker (public/sw.js)', () => {
  const worker = () => readFileSync(join(root, 'public', 'sw.js'), 'utf8');
  const precached = () => [...worker().matchAll(/url:"([^"]+)",revision/g)].map((match) => match[1] as string);
  const fileOf = (url: string) => {
    if (url.startsWith('/_next/')) return join(root, '.next', url.slice('/_next/'.length));
    if (url.endsWith('/offline')) return join(root, '.next', 'server', 'app', `${url.slice(1)}.html`);
    return join(root, 'public', url.slice(1));
  };

  it('existe, avec la page hors connexion de chaque langue', () => {
    for (const locale of ['fr', 'en', 'es', 'pt', 'ar']) expect(precached()).toContain(`/${locale}/offline`);
  });

  it('n’installe que la page hors connexion, ses fichiers et l’icône : aucune autre page, aucune API', () => {
    const other = precached().filter(
      (url) => !url.startsWith('/_next/static/') && !/^\/(?:fr|en|es|pt|ar)\/offline$/.test(url) && url !== '/icons/icon-192.png',
    );
    expect(other).toEqual([]);
  });

  it('poids : service worker de 20 Ko au plus et 320 Ko au plus à l’installation, une fois compressés', () => {
    const size = (path: string) => gzipSync(readFileSync(path)).length;
    expect(size(join(root, 'public', 'sw.js'))).toBeLessThanOrEqual(20 * 1024);
    const total = precached().reduce((sum, url) => sum + size(fileOf(url)), 0);
    expect(total).toBeLessThanOrEqual(320 * 1024);
  });
});

// Pages publiques (prompt 17) : aucune n'est rendue dynamiquement par erreur. Le manifeste de pré-rendu ne liste QUE les routes
// statiques ou ISR : une page publique absente de ses listes est dynamique (« ƒ » dans la sortie du build).
describe('sortie du build : pages publiques statiques ou ISR (rendering-strategy.md, section 2.1)', () => {
  type Manifest = {
    routes: Record<string, { initialRevalidateSeconds: number | false; srcRoute: string; routeType: string; compute?: string }>;
    dynamicRoutes: Record<string, { fallback: string | false | null }>;
  };
  const manifest = (): Manifest => JSON.parse(readFileSync(join(root, '.next', 'prerender-manifest.json'), 'utf8')) as Manifest;
  const locales = ['fr', 'en', 'es', 'pt', 'ar'];

  it('accueil et recherche : un pré-rendu STATIQUE par langue, sans régénération, paramètres fermés (langue inconnue : 404 sans génération)', () => {
    const { routes, dynamicRoutes } = manifest();
    for (const route of ['/[locale]', '/[locale]/search', '/[locale]/login', '/[locale]/signup', '/[locale]/forgot-password']) {
      expect(dynamicRoutes[route]?.fallback, route).toBe(false);
    }
    for (const locale of locales) {
      for (const path of [`/${locale}`, `/${locale}/search`]) {
        expect(routes[path], path).toBeDefined();
        expect(routes[path]?.initialRevalidateSeconds, path).toBe(false);
      }
    }
  });

  it('fiche et menus d’un restaurant : routes ISR à la demande (repli « bloquant », jamais fermé, aucune page produite au déploiement)', () => {
    const { routes, dynamicRoutes } = manifest();
    for (const route of ['/[locale]/restaurants/[slug]', '/[locale]/restaurants/[slug]/menus']) {
      expect(dynamicRoutes[route], route).toBeDefined();
      // `false` fermerait la route : tout restaurant non généré répondrait 404 (constaté à la phase 17).
      expect(dynamicRoutes[route]?.fallback, route).toBeNull();
      expect(Object.values(routes).filter((entry) => entry.srcRoute === route), route).toEqual([]);
    }
  });

  it('les pages privées et l’authentification dynamique ne figurent pas parmi les pages publiques mises en cache', () => {
    const { routes, dynamicRoutes } = manifest();
    const listed = [...Object.keys(routes), ...Object.keys(dynamicRoutes)];

    expect(listed.filter((path) => /dashboard|admin|verify-email|reset-password/.test(path))).toEqual([]);
  });
});
