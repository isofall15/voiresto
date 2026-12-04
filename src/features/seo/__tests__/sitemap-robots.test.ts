import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { locales } from '@/i18n/config';
import { AUTH_ROUTE_SEGMENTS, PRIVATE_SEGMENTS } from '@/lib/security/headers';
import { disallowedPaths, robotsRules } from '../services/robots';
import {
  SITEMAP_RESTAURANTS_PER_FILE,
  SITEMAP_URL_LIMIT,
  sitemapEntries,
  sitemapFileCount,
  type SitemapRestaurant,
} from '../services/sitemap';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock('@/lib/env/client', () => ({ clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.voiresto.com' } }));
vi.mock('@/lib/platform/public-settings', () => ({ getEnabledLocales: async () => ['fr', 'en', 'es', 'pt', 'ar'] }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));

const rpc = vi.fn();
vi.mock('@/lib/supabase/public', () => ({
  createPublicClient: () => ({ rpc: (name: string, args: unknown) => ({ abortSignal: () => rpc(name, args) }) }),
}));

const { robotsFile, sitemapFile, sitemapIds } = await import('../services/site-files');
const { readSitemapPage } = await import('../queries/load-sitemap');

const ORIGIN = 'https://www.voiresto.com';
const restaurants: SitemapRestaurant[] = [
  { slug: 'chez-awa', lastModified: '2026-12-01T10:00:00+00:00' },
  { slug: 'le-baobab', lastModified: '2026-12-02T10:00:00+00:00' },
];
const rows = (total: number) => ({
  data: [{ slug: 'chez-awa', last_modified: '2026-12-01T10:00:00+00:00', total }],
  error: null,
});

afterEach(() => {
  rpc.mockReset();
  delete process.env.NEXT_PHASE;
});

describe('plan de site', () => {
  const entries = sitemapEntries({ origin: ORIGIN, locales, restaurants, includeStaticPages: true });

  it('contient l’accueil, la recherche et les deux pages de chaque restaurant, dans chaque langue', () => {
    expect(entries).toHaveLength((2 + restaurants.length * 2) * locales.length);
    const urls = entries.map((entry) => entry.url);
    expect(new Set(urls).size).toBe(urls.length);
    for (const url of [`${ORIGIN}/fr`, `${ORIGIN}/ar/search`, `${ORIGIN}/pt/restaurants/le-baobab/menus`]) expect(urls).toContain(url);
  });

  it('chaque entrée annonce toutes ses versions par langue et « x-default »', () => {
    for (const entry of entries) {
      const languages = entry.alternates?.languages as Record<string, string>;
      expect(Object.keys(languages)).toEqual([...locales, 'x-default']);
      expect(Object.values(languages)).toContain(entry.url);
    }
  });

  it('donne la date de dernière modification des restaurants, aucune pour les pages fixes', () => {
    const dated = entries.filter((entry) => entry.url.includes('/restaurants/le-baobab'));
    expect(dated.every((entry) => entry.lastModified === '2026-12-02T10:00:00+00:00')).toBe(true);
    expect(entries.find((entry) => entry.url === `${ORIGIN}/fr`)).not.toHaveProperty('lastModified');
  });

  it('n’expose aucune adresse privée, d’authentification ou d’API', () => {
    const everything = JSON.stringify(entries);
    expect(everything).not.toMatch(new RegExp(`/(${[...PRIVATE_SEGMENTS, ...AUTH_ROUTE_SEGMENTS, 'api'].join('|')})\\b`));
  });

  it('se découpe en plusieurs fichiers, chacun très en dessous de la limite de 50 000 adresses', () => {
    expect(sitemapFileCount(0)).toBe(1);
    expect(sitemapFileCount(SITEMAP_RESTAURANTS_PER_FILE)).toBe(1);
    expect(sitemapFileCount(SITEMAP_RESTAURANTS_PER_FILE + 1)).toBe(2);
    expect(sitemapFileCount(1201)).toBe(3);
    expect((SITEMAP_RESTAURANTS_PER_FILE * 2 + 2) * locales.length).toBeLessThanOrEqual(SITEMAP_URL_LIMIT);
  });
});

describe('fichiers servis', () => {
  it('annonce autant de fichiers que nécessaire et lit la tranche de chacun', async () => {
    rpc.mockResolvedValue(rows(1201));
    expect(await sitemapIds()).toEqual([0, 1, 2]);

    rpc.mockClear();
    const second = await sitemapFile(1);
    expect(rpc).toHaveBeenCalledWith('public_sitemap_restaurants', { p_offset: 500, p_limit: 500 });
    // Les pages fixes ne figurent que dans le premier fichier.
    expect(second.map((entry) => entry.url)).not.toContain(`${ORIGIN}/fr`);
    expect((await sitemapFile(0)).map((entry) => entry.url)).toContain(`${ORIGIN}/fr`);

    expect((await robotsFile()).sitemap).toEqual([0, 1, 2].map((id) => `${ORIGIN}/sitemap/${id}.xml`));
  });

  it('sans restaurant, un seul fichier avec les pages fixes', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await sitemapIds()).toEqual([0]);
    expect(await sitemapFile(0)).toHaveLength(2 * locales.length);
  });

  it('en service, une base injoignable est une erreur (la version précédente reste servie)', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000' } });
    await expect(sitemapFile(0)).rejects.toThrow('Lecture du plan de site impossible');
  });

  it('pendant une construction sans base, le plan de site ne contient que les pages fixes', async () => {
    process.env.NEXT_PHASE = 'phase-production-build';
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000' } });
    expect(await sitemapIds()).toEqual([0]);
    expect(await sitemapFile(0)).toHaveLength(2 * locales.length);
  });

  it('refuse toute colonne inattendue venue de la base', async () => {
    rpc.mockResolvedValue({ data: [{ ...rows(1).data[0], owner_id: 'x' }], error: null });
    await expect(readSitemapPage(0)).rejects.toThrow();
  });
});

describe('consignes aux robots', () => {
  const rules = robotsRules(ORIGIN, [0]);
  const rule = Array.isArray(rules.rules) ? rules.rules[0]! : rules.rules;

  it('autorise les pages publiques et cite le plan de site', () => {
    expect(rule).toMatchObject({ userAgent: '*', allow: '/' });
    expect(rules.sitemap).toEqual([`${ORIGIN}/sitemap/0.xml`]);
    for (const path of ['/fr', '/fr/search', '/ar/restaurants/chez-awa', '/en/restaurants/chez-awa/menus', '/opengraph-image.jpg']) {
      expect(disallowedPaths().some((blocked) => path.startsWith(blocked)), path).toBe(false);
    }
  });

  it('interdit l’API, les espaces privés et l’authentification dans les cinq langues', () => {
    expect(disallowedPaths()).toContain('/api/');
    for (const locale of locales) {
      for (const segment of ['dashboard', 'admin', 'login', 'signup', 'verify-email', 'forgot-password', 'reset-password']) {
        expect(disallowedPaths()).toContain(`/${locale}/${segment}`);
      }
    }
  });
});

describe('indexation des pages (lecture des sources)', () => {
  const root = join(process.cwd(), 'src', 'app', '[locale]');
  const folders = (directory: string) => readdirSync(directory).filter((name) => statSync(join(directory, name)).isDirectory());
  const files = (directory: string): string[] =>
    readdirSync(directory).flatMap((name) => {
      const path = join(directory, name);
      return statSync(path).isDirectory() ? files(path) : [path];
    });
  const source = (path: string) => readFileSync(path, 'utf8');

  it('la liste des pages d’authentification suit les dossiers du site', () => {
    expect(folders(join(root, '(auth)')).sort()).toEqual([...AUTH_ROUTE_SEGMENTS].sort());
    for (const group of ['(dashboard)', '(admin)']) {
      for (const folder of folders(join(root, group))) expect(PRIVATE_SEGMENTS as readonly string[]).toContain(folder);
    }
  });

  it.each(['(auth)', '(dashboard)', '(admin)'])('le gabarit %s déclare « noindex » et aucune page ne le contredit', (group) => {
    expect(source(join(root, group, 'layout.tsx'))).toContain('robots: { index: false, follow: false }');
    for (const file of files(join(root, group))) expect(source(file), file).not.toMatch(/index:\s*true/);
  });

  it('les pages publiques ne sont ni interdites à l’indexation ni rendues à chaque visite', () => {
    expect(existsSync(join(root, 'layout.tsx'))).toBe(true);
    expect(source(join(root, 'layout.tsx'))).not.toContain('index: false');
    for (const file of files(join(root, '(public)'))) {
      expect(source(file), file).not.toContain('force-dynamic');
      expect(source(file), file).not.toContain('index: false');
    }
  });
});
