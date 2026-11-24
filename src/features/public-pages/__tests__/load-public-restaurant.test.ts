import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

// Le cache de données de Next.js ne tourne pas hors d'une requête : double qui exécute la fonction et enregistre ses étiquettes.
const cacheCalls: { keys: string[]; options: { revalidate?: number; tags?: string[] } }[] = [];
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => Promise<unknown>, keys: string[], options: { revalidate?: number; tags?: string[] }) => {
    cacheCalls.push({ keys, options });
    return fn;
  },
}));
vi.mock('@/lib/env/client', () => ({ clientEnv: { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon' } }));

type Result = { data: unknown; error: { code: string } | null };
type Query = { table: string; columns: string; filters: [string, unknown][] };

const queries: Query[] = [];
let results: Record<string, Result> = {};
const signed = vi.fn();

vi.mock('@/lib/supabase/public', () => ({
  createPublicClient: () => ({
    from: (table: string) => ({
      select: (columns: string) => {
        const query: Query = { table, columns, filters: [] };
        queries.push(query);
        const settle = () => Promise.resolve(results[table] ?? { data: null, error: null });
        const chain: Record<string, unknown> = {
          eq: (column: string, value: unknown) => (query.filters.push([column, value]), chain),
          in: (column: string, value: unknown) => (query.filters.push([column, value]), chain),
          order: () => chain,
          limit: () => chain,
          abortSignal: () => chain,
          maybeSingle: settle,
          then: (resolve: (value: Result) => void, reject: (reason: unknown) => void) => settle().then(resolve, reject),
        };
        return chain;
      },
    }),
  }),
}));
vi.mock('@/features/restaurant-photos/queries/photo-views', () => ({
  signStoragePaths: signed,
}));

const { loadPublicRestaurant, readPublicRestaurant } = await import('../queries/load-public-restaurant');
const { PUBLIC_IMAGE_URL_SECONDS, PUBLIC_REVALIDATE_SECONDS } = await import('../types/public-pages');

const RESTAURANT = '11111111-1111-4111-8111-111111111111';
const COUNTRY = '22222222-2222-4222-8222-222222222222';
const REGION = '33333333-3333-4333-8333-333333333333';
const LUNCH = '44444444-4444-4444-8444-444444444444';
const DINNER = '44444444-4444-4444-8444-444444444445';
const PHOTO = '55555555-5555-4555-8555-555555555555';
const MENU = '66666666-6666-4666-8666-666666666666';

const restaurantRow = {
  id: RESTAURANT,
  slug: 'chez-awa-k3j9x2',
  name: 'Chez Awa',
  description: 'Cuisine maison',
  country_id: COUNTRY,
  region_id: REGION,
  department_id: null,
  arrondissement_id: null,
  commune_id: null,
  locality_id: null,
  neighborhood: 'Plateau',
  manual_locality: null,
  phone_country_code: '221',
  phone_number: '771234567',
  timezone: 'Africa/Dakar',
};

beforeEach(() => {
  queries.length = 0;
  cacheCalls.length = 0;
  signed.mockReset().mockImplementation(async (_client, _bucket, paths: string[]) => new Map(paths.map((path) => [path, `https://signe.test/${path}`])));
  results = {
    public_restaurants: { data: restaurantRow, error: null },
    public_restaurant_photos: {
      data: [{ id: PHOTO, storage_path: 'r/p.webp', thumbnail_path: 'r/t.webp', alt_text: 'Chez Awa', position: 0, is_primary: true, width: 1200, height: 900 }],
      error: null,
    },
    public_menu_categories: {
      data: [
        { id: DINNER, kind: 'dinner', start_time: '22:00:00', end_time: '02:00:00' },
        { id: LUNCH, kind: 'lunch', start_time: '11:00:00', end_time: '15:00:00' },
      ],
      error: null,
    },
    public_restaurant_menus: {
      data: [{ id: MENU, category_id: LUNCH, name: 'Thiéboudienne', description: 'Riz', photo_path: 'r/m.webp', thumbnail_path: 'r/mt.webp', position: 1 }],
      error: null,
    },
    administrative_regions: { data: [{ id: REGION, name: 'Dakar', translations: { en: 'Dakar' } }], error: null },
    countries: { data: { iso2: 'SN', names: { fr: 'Sénégal' } }, error: null },
  };
});

describe('lecture publique d’un restaurant', () => {
  it('ne lit que les VUES publiques, avec des colonnes listées une à une (jamais « * »), et jamais la position précise', async () => {
    await readPublicRestaurant('chez-awa-k3j9x2');

    expect(queries.map((query) => query.table).sort()).toEqual(
      ['administrative_regions', 'countries', 'public_menu_categories', 'public_restaurant_menus', 'public_restaurant_photos', 'public_restaurants'].sort(),
    );
    for (const query of queries) {
      expect(query.columns, query.table).not.toContain('*');
      for (const secret of ['owner_id', 'status', 'is_publicly_visible', 'latitude', 'longitude', 'email']) {
        expect(query.columns, `${query.table} : ${secret}`).not.toContain(secret);
      }
    }
    // Aucune table de base (restaurants, subscriptions, profiles...) n'est lue.
    expect(queries.some((query) => ['restaurants', 'subscriptions', 'profiles', 'payments'].includes(query.table))).toBe(false);
    // Le restaurant est cherché par son identifiant d'URL (requête paramétrée).
    expect(queries.find((query) => query.table === 'public_restaurants')?.filters).toEqual([['slug', 'chez-awa-k3j9x2']]);
  });

  it('assemble le cliché : localisation, photos signées 24 h, services dans l’ordre de la journée, horaires « HH:MM »', async () => {
    const snapshot = await readPublicRestaurant('chez-awa-k3j9x2');

    expect(snapshot).toMatchObject({
      id: RESTAURANT,
      slug: 'chez-awa-k3j9x2',
      name: 'Chez Awa',
      timezone: 'Africa/Dakar',
      phoneCountryCode: '221',
      neighborhood: 'Plateau',
      place: { country: { name: 'SN', translations: { fr: 'Sénégal' } }, region: { name: 'Dakar' }, department: null },
    });
    expect(snapshot?.photos).toEqual([
      { id: PHOTO, alt: 'Chez Awa', isPrimary: true, position: 0, width: 1200, height: 900, thumbnailUrl: 'https://signe.test/r/t.webp', fullUrl: 'https://signe.test/r/p.webp' },
    ]);
    expect(snapshot?.services.map((service) => [service.kind, service.startTime, service.endTime])).toEqual([
      ['lunch', '11:00', '15:00'],
      ['dinner', '22:00', '02:00'],
    ]);
    expect(snapshot?.services[0]?.menus).toEqual([{ id: MENU, name: 'Thiéboudienne', description: 'Riz', photoUrl: 'https://signe.test/r/mt.webp' }]);
    // Une seule requête de stockage par seau, avec la durée des pages ISR (24 h).
    expect(signed).toHaveBeenCalledTimes(2);
    for (const call of signed.mock.calls) expect(call[3]).toBe(PUBLIC_IMAGE_URL_SECONDS);
  });

  it('une adresse d’image qui n’a pas pu être signée n’empêche pas la page : photo absente', async () => {
    signed.mockResolvedValue(new Map());
    const snapshot = await readPublicRestaurant('chez-awa-k3j9x2');

    expect(snapshot?.photos[0]).toMatchObject({ thumbnailUrl: null, fullUrl: null });
    expect(snapshot?.services[0]?.menus[0]?.photoUrl).toBeNull();
  });

  it('restaurant non éligible (la vue ne le montre pas) : null, sans autre lecture', async () => {
    results.public_restaurants = { data: null, error: null };

    expect(await readPublicRestaurant('chez-awa-k3j9x2')).toBeNull();
    expect(queries).toHaveLength(1);
  });

  it('schéma STRICT : une colonne en plus dans la vue (donnée privée) fait échouer la lecture au lieu de partir dans la page', async () => {
    results.public_restaurants = { data: { ...restaurantRow, owner_id: '99999999-9999-4999-8999-999999999999' }, error: null };

    await expect(readPublicRestaurant('chez-awa-k3j9x2')).rejects.toThrow();

    results.public_restaurants = { data: restaurantRow, error: null };
    results.public_restaurant_menus = { data: [{ id: MENU, category_id: LUNCH, name: 'X', description: null, photo_path: null, thumbnail_path: null, position: 1, is_active: true }], error: null };
    await expect(readPublicRestaurant('chez-awa-k3j9x2')).rejects.toThrow();
  });

  it('une erreur de la base lève (la page n’est pas mise en cache avec un contenu vide) et ne cite que le code SQL', async () => {
    results.public_menu_categories = { data: null, error: { code: '57014' } };

    await expect(readPublicRestaurant('chez-awa-k3j9x2')).rejects.toThrow('code 57014');
  });
});

describe('mise en cache de la lecture publique', () => {
  it('étiquette du restaurant (celle de l’invalidation) et de la géographie, dix minutes', async () => {
    await loadPublicRestaurant('chez-awa-k3j9x2');

    expect(cacheCalls).toHaveLength(1);
    expect(cacheCalls[0]).toEqual({
      keys: ['public-restaurant', 'chez-awa-k3j9x2'],
      options: { revalidate: PUBLIC_REVALIDATE_SECONDS, tags: ['restaurant:chez-awa-k3j9x2', 'geography'] },
    });
  });

  it('un identifiant d’URL invalide ne déclenche AUCUNE lecture ni entrée de cache', async () => {
    for (const slug of ['A B', '../x', 'a', '', 'x'.repeat(90), 'chez awa']) {
      expect(await loadPublicRestaurant(slug), slug).toBeNull();
    }
    expect(queries).toHaveLength(0);
    expect(cacheCalls).toHaveLength(0);
  });
});
