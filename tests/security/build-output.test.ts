import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
