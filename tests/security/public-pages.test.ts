import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC_IMAGE_URL_SECONDS, PUBLIC_REVALIDATE_SECONDS } from '../../src/features/public-pages/types/public-pages';
import { listFiles, root } from './helpers';

// Pages publiques (prompt 17) : règles vérifiées sur les SOURCES. Les mêmes règles sont vérifiées sur le serveur de production
// (en-têtes de cache, absence de cookie, absence de champ privé) par tests/e2e/public-pages.spec.ts.

/** Code sans commentaires : les règles portent sur le code, pas sur la documentation qui cite les motifs interdits. */
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = (path: string) => withoutComments(readFileSync(join(root, path), 'utf8'));
const sources = (dir: string) =>
  listFiles(join(root, dir)).filter((file) => /\.(ts|tsx)$/.test(file) && !/__tests__|\.test\./.test(file));

const publicRoutes = sources('src/app/[locale]/(public)');
const publicFeature = sources('src/features/public-pages');
const rel = (file: string) => relative(root, file).replaceAll('\\', '/');

describe('aucune page publique n’est rendue dynamiquement par erreur', () => {
  it('ni « force-dynamic », ni cookies, ni en-têtes, ni paramètres de requête dans les pages publiques et leur fonctionnalité', () => {
    expect(publicRoutes.length).toBeGreaterThan(3);
    for (const file of [...publicRoutes, ...publicFeature]) {
      const source = withoutComments(readFileSync(file, 'utf8'));
      expect(source, rel(file)).not.toMatch(/force-dynamic/);
      expect(source, rel(file)).not.toMatch(/\bcookies\s*\(/);
      expect(source, rel(file)).not.toMatch(/\bheaders\s*\(/);
      expect(source, rel(file)).not.toMatch(/\bsearchParams\b/);
      expect(source, rel(file)).not.toMatch(/next\/headers/);
      expect(source, rel(file)).not.toMatch(/lib\/supabase\/(server|admin)/);
    }
  });

  it('le gabarit de langue et le gabarit public sont statiques (aucune lecture de cookie ni d’en-tête)', () => {
    for (const path of ['src/app/[locale]/layout.tsx', 'src/app/[locale]/(public)/layout.tsx']) {
      const source = read(path);
      expect(source, path).not.toMatch(/force-dynamic|next\/headers|\bcookies\s*\(|\bheaders\s*\(/);
    }
  });

  it('le gabarit de langue ne ferme PAS les paramètres (dynamicParams = false) : il fermerait aussi les pages de restaurants', () => {
    // Un seul segment qui ferme ses paramètres ferme toute la route (constaté à la phase 17) : un restaurant jamais généré répondrait
    // 404. La langue reste validée par requireLocale dans chaque gabarit et chaque page.
    expect(read('src/app/[locale]/layout.tsx')).not.toMatch(/dynamicParams\s*=\s*false/);
    for (const path of ['src/app/[locale]/(public)/restaurants/[slug]/page.tsx', 'src/app/[locale]/(public)/restaurants/[slug]/menus/page.tsx']) {
      expect(read(path), path).not.toMatch(/dynamicParams\s*=\s*false/);
    }
  });

  it('les pages statiques qui ne dépendent que de la langue ferment elles-mêmes leurs paramètres (langue inconnue : 404 sans génération)', () => {
    for (const path of [
      'src/app/[locale]/(public)/page.tsx',
      'src/app/[locale]/(public)/search/page.tsx',
      'src/app/[locale]/(auth)/login/page.tsx',
      'src/app/[locale]/(auth)/signup/page.tsx',
      'src/app/[locale]/(auth)/forgot-password/page.tsx',
      'src/app/[locale]/design-system/page.tsx',
    ]) {
      expect(read(path), path).toMatch(/export const dynamicParams = false;/);
    }
  });

  it('chaque page et chaque gabarit publics valident la langue (liste blanche) avant toute lecture', () => {
    for (const path of [
      'src/app/[locale]/(public)/page.tsx',
      'src/app/[locale]/(public)/search/page.tsx',
      'src/app/[locale]/(public)/restaurants/[slug]/page.tsx',
      'src/app/[locale]/(public)/restaurants/[slug]/menus/page.tsx',
      'src/app/[locale]/(public)/layout.tsx',
    ]) {
      expect(read(path), path).toContain('requireLocale');
    }
  });

  it('pages de restaurant et de menus : ISR de dix minutes (littéral égal à la constante), aucune page produite au déploiement', () => {
    for (const path of ['src/app/[locale]/(public)/restaurants/[slug]/page.tsx', 'src/app/[locale]/(public)/restaurants/[slug]/menus/page.tsx']) {
      const source = read(path);
      const match = /export const revalidate = (\d+);/.exec(source);
      expect(Number(match?.[1]), path).toBe(PUBLIC_REVALIDATE_SECONDS);
      expect(source, path).toMatch(/export function generateStaticParams\(\)\s*\{\s*return \[\];\s*\}/);
    }
    expect(PUBLIC_REVALIDATE_SECONDS).toBe(600);
  });

  it('les adresses signées des images valent plus longtemps que la plus longue vie d’une page servie (régénération comprise)', () => {
    const config = read('next.config.ts');
    const match = /expireTime:\s*([\d\s*]+),/.exec(config);
    const expireTime = (match?.[1] ?? '').split('*').map((part) => Number(part.trim())).reduce((product, part) => product * part, 1);

    expect(expireTime).toBeGreaterThanOrEqual(PUBLIC_REVALIDATE_SECONDS);
    // Une page peut vivre `expireTime` secondes au plus dans le cache ; ses images doivent valoir au moins autant, avec une marge.
    expect(PUBLIC_IMAGE_URL_SECONDS).toBeGreaterThanOrEqual(expireTime + PUBLIC_REVALIDATE_SECONDS + 3 * 60 * 60);
  });
});

describe('lectures publiques : uniquement les vues publiques, jamais la clé de service', () => {
  it('la lecture d’un restaurant ne touche que les quatre vues publiques, les zones et les pays', () => {
    const source = read('src/features/public-pages/queries/load-public-restaurant.ts');
    const tables = [...source.matchAll(/\.from\('([a-z_]+)'\)/g)].map((match) => match[1]);

    expect([...new Set(tables)].sort()).toEqual(
      ['administrative_regions', 'countries', 'public_menu_categories', 'public_restaurant_menus', 'public_restaurant_photos', 'public_restaurants'].sort(),
    );
    expect(source).toContain('createPublicClient');
    expect(source).not.toMatch(/createAdminClient|service_role|SERVICE_ROLE|supabase\/server|supabase\/admin/);
    expect(source).not.toMatch(/\.select\('\*'\)|select\(\s*`\s*\*/);
  });

  it('aucune page publique n’utilise le client administrateur ni les variables secrètes', () => {
    for (const file of [...publicRoutes, ...publicFeature]) {
      expect(withoutComments(readFileSync(file, 'utf8')), rel(file)).not.toMatch(/createAdminClient|env\/server|serverEnv|service_role/);
    }
  });
});

describe('aucune injection depuis les textes saisis, liens externes protégés', () => {
  it('aucun dangerouslySetInnerHTML ni « eval » dans les pages publiques et les composants qu’elles utilisent', () => {
    const shared = [
      ...sources('src/components/ui'),
      ...sources('src/features/menus/components'),
      ...sources('src/features/search/components'),
    ];
    for (const file of [...publicRoutes, ...publicFeature, ...shared]) {
      expect(withoutComments(readFileSync(file, 'utf8')), rel(file)).not.toMatch(/dangerouslySetInnerHTML|\beval\s*\(|new Function\(/);
    }
  });

  it('chaque lien qui s’ouvre dans un nouvel onglet porte rel="noopener noreferrer"', () => {
    const files = [...publicFeature, ...sources('src/features/search/components'), ...sources('src/components/layout')];
    let checked = 0;
    for (const file of files) {
      const source = withoutComments(readFileSync(file, 'utf8'));
      for (const match of source.matchAll(/target="_blank"/g)) {
        checked += 1;
        const around = source.slice(Math.max(0, match.index - 300), match.index + 300);
        expect(around, `${rel(file)} près de ${match.index}`).toContain('rel="noopener noreferrer"');
      }
    }
    // Au moins la galerie, les contacts et la carte de recherche.
    expect(checked).toBeGreaterThanOrEqual(3);
  });
});

describe('invalidation du cache : chaque écriture qui change ce que voit le public la demande', () => {
  const hooks: [string, number][] = [
    ['src/features/restaurants/actions/update-restaurant.ts', 1],
    ['src/features/restaurants/actions/archive-restaurant.ts', 1],
    ['src/features/menus/actions/menu-crud.ts', 5],
    ['src/features/menus/actions/menu-category.ts', 1],
    ['src/features/menus/actions/menu-photo.ts', 2],
    ['src/features/restaurant-photos/actions/manage-photos.ts', 3],
    ['src/features/restaurant-photos/actions/upload-photos.ts', 1],
  ];

  it.each(hooks)('%s appelle l’invalidation au moins %i fois', (path, minimum) => {
    const source = read(path);
    const calls = source.match(/revalidateRestaurantPages(ById)?\(/g) ?? [];

    expect(calls.length, path).toBeGreaterThanOrEqual(minimum);
  });

  it('le module d’invalidation utilise l’étiquette du restaurant et une expiration immédiate', () => {
    const source = read('src/lib/cache/restaurant-pages.ts');

    expect(source).toContain('revalidateTag(restaurantPageTag(slug), { expire: 0 })');
    expect(read('src/features/public-pages/queries/load-public-restaurant.ts')).toContain('restaurantPageTag(slug)');
  });

  it('la façade du dossier des restaurants réexporte le module neutre (pas de dépendance circulaire entre fonctionnalités)', () => {
    expect(read('src/features/restaurants/services/revalidate-public.ts')).toContain("@/lib/cache/restaurant-pages");
    for (const path of ['src/features/menus/actions/menu-crud.ts', 'src/features/restaurant-photos/actions/manage-photos.ts']) {
      expect(read(path), path).toContain("@/lib/cache/restaurant-pages");
      expect(read(path), path).not.toContain('features/restaurants');
    }
  });
});
