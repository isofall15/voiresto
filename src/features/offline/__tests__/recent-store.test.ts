// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { purgeLocalData } from '../services/purge';
import { addVisit, readRecent, recordVisit, type RecentRestaurant, type Visit } from '../services/recent-store';

const visit = (slug: string, over: Partial<Visit> = {}): Visit => ({
  slug,
  locale: 'fr',
  name: `Restaurant ${slug}`,
  place: 'Plateau, Dakar',
  kind: 'restaurant',
  ...over,
});
const at = (minute: number) => new Date(Date.UTC(2026, 11, 4, 10, minute));

afterEach(() => vi.unstubAllGlobals());

describe('derniers restaurants consultés', () => {
  it('le plus récent d’abord, un seul enregistrement par restaurant, fiche et menus réunis', () => {
    let entries: RecentRestaurant[] = [];
    entries = addVisit(entries, visit('a'), at(1)).entries;
    entries = addVisit(entries, visit('b'), at(2)).entries;
    entries = addVisit(entries, visit('a', { kind: 'menus' }), at(3)).entries;

    expect(entries.map((entry) => entry.slug)).toEqual(['a', 'b']);
    expect(entries[0]).toMatchObject({
      updatedAt: at(3).toISOString(),
      pages: { restaurant: '/fr/restaurants/a', menus: '/fr/restaurants/a/menus' },
    });
  });

  it('une visite dans une autre langue ne mélange pas les adresses', () => {
    const first = addVisit([], visit('a'), at(1)).entries;
    const [entry] = addVisit(first, visit('a', { locale: 'ar', kind: 'menus' }), at(2)).entries;
    expect(entry?.pages).toEqual({ menus: '/ar/restaurants/a/menus' });
  });

  it('plafond de vingt restaurants : les plus anciens sortent', () => {
    let entries: RecentRestaurant[] = [];
    let removed: string[] = [];
    for (let index = 0; index < 23; index++) {
      const next = addVisit(entries, visit(`r${index}`), at(index));
      entries = next.entries;
      removed = removed.concat(next.removed.map((entry) => entry.slug));
    }
    expect(entries).toHaveLength(20);
    expect(entries[0]?.slug).toBe('r22');
    expect(removed).toEqual(['r0', 'r1', 'r2']);
  });

  it('sans stockage dans le navigateur : rien ne casse', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(recordVisit(visit('a'))).resolves.toBeUndefined();
    await expect(readRecent()).resolves.toEqual([]);
  });
});

describe('purge à la déconnexion', () => {
  it('efface les pages et les photos gardées, pas les fichiers de l’application', async () => {
    const deleted: string[] = [];
    vi.stubGlobal('caches', { delete: async (name: string) => deleted.push(name) > 0 });
    await purgeLocalData();
    expect(deleted.sort()).toEqual(['voiresto-images', 'voiresto-pages']);
  });

  it('n’échoue jamais : la déconnexion passe d’abord', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('caches', { delete: () => Promise.reject(new Error('refusé')) });
    await expect(purgeLocalData()).resolves.toBeUndefined();
    vi.stubGlobal('caches', undefined);
    await expect(purgeLocalData()).resolves.toBeUndefined();
  });
});
