import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import type { SearchResultView } from '../types/search';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com' },
}));

const HMAC = 'essai-cle-hmac-00000000000000000000000';
let limiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => HMAC,
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_search',
    ip: '41.82.10.5',
    ipHash: 'd'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn(async () => true) }));

const searchRestaurants = vi.fn();
vi.mock('../queries/search-restaurants', () => ({ searchRestaurants }));

const { searchRoute, SEARCH_CACHE_CONTROL } = await import('../api/search-route');

const COUNTRY = '4a1f0000-0000-4000-8000-000000000001';
const get = (query: string, headers: Record<string, string> = {}) =>
  new Request(`https://www.nearesto.com/api/search?${query}`, { headers });

let nextId = 0;
function row(index: number, patch: Partial<SearchResultView> = {}): SearchResultView {
  nextId += 1;
  return {
    id: `7a000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    slug: `restaurant-${index}`,
    name: `Restaurant ${String(index).padStart(2, '0')}`,
    thumbnailUrl: null,
    distanceMeters: 100 * index,
    phoneCountryCode: '221',
    phoneNumber: '771234567',
    ...patch,
  };
}
const page = (count: number, patch: Partial<SearchResultView> = {}) =>
  Array.from({ length: count }, (_, index) => row(index + 1, patch));

let logged: LogEntry[];
beforeEach(() => {
  limiter = new MemoryRateLimiter();
  searchRestaurants.mockReset().mockResolvedValue(page(3));
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
  vi.unstubAllEnvs();
});

describe('GET /api/search : recherche de proximité', () => {
  it('arrondit la position à trois décimales AVANT la requête, fixe la page à dix et répond sans cookie', async () => {
    const response = await searchRoute(get('lat=14.693425&lng=-17.446789'));

    expect(response.status).toBe(200);
    expect(searchRestaurants).toHaveBeenCalledTimes(1);
    expect(searchRestaurants.mock.calls[0]?.[0]).toEqual({
      position: { latitude: 14.693, longitude: -17.447 },
      q: null,
      country: null,
      area: null,
      neighborhood: null,
      limit: 10,
      after: null,
      withSponsored: true,
    });
    expect(response.headers.get('Set-Cookie')).toBeNull();
  });

  it('cache : public, s-maxage court et stale-while-revalidate', async () => {
    const response = await searchRoute(get('lat=14.693&lng=-17.447'));
    const cacheControl = response.headers.get('Cache-Control') ?? '';

    expect(cacheControl).toBe(SEARCH_CACHE_CONTROL);
    expect(cacheControl).toMatch(/^public, /);
    expect(cacheControl).toMatch(/s-maxage=30\b/);
    expect(cacheControl).toMatch(/stale-while-revalidate=60\b/);
  });

  it('réponse MINIMALE : la liste des résultats et le curseur, sept champs par restaurant, aucun autre', async () => {
    searchRestaurants.mockResolvedValue([row(1, { thumbnailUrl: 'https://exemple.test/sign/a.webp?token=x' })]);
    const body = (await (await searchRoute(get('lat=14.693&lng=-17.447'))).json()) as {
      results: Record<string, unknown>[];
    };

    expect(Object.keys(body).sort()).toEqual(['nextCursor', 'results']);
    expect(Object.keys(body.results[0] ?? {}).sort()).toEqual([
      'distanceMeters',
      'id',
      'name',
      'phoneCountryCode',
      'phoneNumber',
      'slug',
      'thumbnailUrl',
    ]);
  });

  it('taille de page demandée supérieure à dix : ramenée à dix (le client ne peut jamais demander plus)', async () => {
    for (const limit of ['11', '50', '10000']) {
      searchRestaurants.mockClear();
      await searchRoute(get(`lat=14.693&lng=-17.447&limit=${limit}`));
      expect(searchRestaurants.mock.calls[0]?.[0]).toMatchObject({ limit: 10 });
    }
  });

  it('une taille inférieure à dix est respectée', async () => {
    await searchRoute(get('lat=14.693&lng=-17.447&limit=4'));
    expect(searchRestaurants.mock.calls[0]?.[0]).toMatchObject({ limit: 4 });
  });

  it('la route ne renvoie jamais plus de dix restaurants à partir de ce que la base a renvoyé', async () => {
    searchRestaurants.mockResolvedValue(page(10));
    const body = (await (await searchRoute(get('lat=14.693&lng=-17.447'))).json()) as { results: unknown[] };

    expect(body.results).toHaveLength(10);
  });
});

describe('paramètres invalides : 422 générique, jamais le détail du champ', () => {
  it.each([
    ['aucun critère', ''],
    ['latitude hors bornes', 'lat=91&lng=10'],
    ['longitude non numérique', 'lat=10&lng=abc'],
    ['lat sans lng', 'lat=10'],
    ['nom trop court', `q=ab&country=${COUNTRY}`],
    ['nom seul, sans zone ni position', 'q=chez'],
    ['pays qui n\'est pas un uuid', 'country=sn'],
    ['paramètre inconnu', `q=chez&country=${COUNTRY}&utm_source=x`],
    ['taille non entière', `q=chez&country=${COUNTRY}&limit=abc`],
    ['curseur démesuré', `q=chez&country=${COUNTRY}&cursor=${'a'.repeat(601)}`],
    ['quartier sans zone', `country=${COUNTRY}&neighborhood=Plateau`],
    ['point (0, 0)', 'lat=0&lng=0'],
  ])('%s', async (_label, query) => {
    const response = await searchRoute(get(query));
    const body = (await response.json()) as { error: Record<string, unknown> };

    expect(response.status).toBe(422);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(body.error.code).toBe('VALIDATION');
    // Seulement des CODES de problème par champ (jamais la valeur reçue ni un message de la base).
    expect(Object.keys(body.error).sort()).toEqual(['code', 'errorId', 'fieldErrors']);
    const fieldErrors = body.error.fieldErrors as Record<string, string[]>;
    for (const codes of Object.values(fieldErrors)) for (const code of codes) expect(code).toMatch(/^[a-z_]{3,40}$/);
    expect(searchRestaurants).not.toHaveBeenCalled();
  });
});

describe('limitation de débit', () => {
  it('au-delà de la règle de recherche (60 par minute et par adresse IP) : 429 avec Retry-After', async () => {
    for (let i = 0; i < RATE_LIMIT_RULES.publicSearch.limit; i += 1) {
      expect((await searchRoute(get('lat=14.693&lng=-17.447'))).status).toBe(200);
    }
    const blocked = await searchRoute(get('lat=14.693&lng=-17.447'));

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(blocked.headers.get('Cache-Control')).toBe('no-store');
  });

  it('énumération : les PAGES SUIVANTES ont leur propre compteur, plus strict (30 par dix minutes)', async () => {
    searchRestaurants.mockResolvedValue(page(10));
    const first = (await (await searchRoute(get('lat=14.693&lng=-17.447'))).json()) as { nextCursor: string };
    expect(first.nextCursor).toBeTruthy();

    const limit = RATE_LIMIT_RULES.searchPages.limit;
    expect(limit).toBe(30);
    for (let i = 0; i < limit; i += 1) {
      const response = await searchRoute(get(`lat=14.693&lng=-17.447&cursor=${first.nextCursor}`));
      expect(response.status).toBe(200);
    }
    const blocked = await searchRoute(get(`lat=14.693&lng=-17.447&cursor=${first.nextCursor}`));
    expect(blocked.status).toBe(429);

    // La première page d'une nouvelle recherche reste possible : seul le défilement en profondeur est freiné.
    expect((await searchRoute(get('lat=14.694&lng=-17.447'))).status).toBe(200);
  });
});

describe('pagination par curseur signé', () => {
  it('une page complète donne un curseur ; la page suivante reprend STRICTEMENT après la dernière ligne', async () => {
    const firstRows = page(10);
    searchRestaurants.mockResolvedValueOnce(firstRows);
    const first = (await (await searchRoute(get('lat=14.693&lng=-17.447'))).json()) as { nextCursor: string };

    searchRestaurants.mockResolvedValueOnce(page(10));
    await searchRoute(get(`lat=14.693&lng=-17.447&cursor=${first.nextCursor}`));

    const last = firstRows.at(-1)!;
    expect(searchRestaurants.mock.calls[1]?.[0]).toMatchObject({
      after: { delivered: 10, id: last.id, distance: last.distanceMeters },
      limit: 10,
    });
  });

  it('une page incomplète (fin des résultats) ne donne aucun curseur', async () => {
    searchRestaurants.mockResolvedValue(page(7));
    const body = (await (await searchRoute(get('lat=14.693&lng=-17.447'))).json()) as { nextCursor: string | null };

    expect(body.nextCursor).toBeNull();
  });

  it('profondeur maximale : la cinquième page est la dernière, sans curseur', async () => {
    let cursor: string | null = null;
    const delivered: number[] = [];
    for (let pageNumber = 1; pageNumber <= 5; pageNumber += 1) {
      searchRestaurants.mockResolvedValueOnce(page(10));
      const url: string = cursor
        ? `lat=14.693&lng=-17.447&cursor=${cursor}`
        : 'lat=14.693&lng=-17.447';
      const body = (await (await searchRoute(get(url))).json()) as { nextCursor: string | null };
      delivered.push(pageNumber * 10);
      cursor = body.nextCursor;
      if (pageNumber < 5) expect(cursor).toBeTruthy();
    }

    expect(cursor).toBeNull();
    expect(delivered).toEqual([10, 20, 30, 40, 50]);
  });

  it('une taille de page réduite près de la profondeur maximale ne la dépasse jamais', async () => {
    // 49 résultats livrés puis une page de 10 demandée : au plus un seul est demandé.
    let cursor: string | null = null;
    for (const size of [10, 10, 10, 10, 9]) {
      searchRestaurants.mockResolvedValueOnce(page(size));
      const url: string = cursor
        ? `lat=14.693&lng=-17.447&limit=${size}&cursor=${cursor}`
        : `lat=14.693&lng=-17.447&limit=${size}`;
      cursor = ((await (await searchRoute(get(url))).json()) as { nextCursor: string | null }).nextCursor;
    }
    searchRestaurants.mockClear();
    searchRestaurants.mockResolvedValueOnce(page(1));
    await searchRoute(get(`lat=14.693&lng=-17.447&cursor=${cursor}`));

    expect(searchRestaurants.mock.calls[0]?.[0]).toMatchObject({ limit: 1 });
  });

  it('curseur falsifié, d\'une autre clé ou d\'une autre recherche : 422 « cursor » invalide, sans appel à la base', async () => {
    searchRestaurants.mockResolvedValueOnce(page(10));
    const first = (await (await searchRoute(get('lat=14.693&lng=-17.447'))).json()) as { nextCursor: string };
    searchRestaurants.mockClear();

    for (const query of [
      `lat=14.693&lng=-17.447&cursor=${first.nextCursor}x`,
      'lat=14.693&lng=-17.447&cursor=n-importe-quoi',
      // Même curseur, autre recherche (autre position, autre nom, autre zone) : refusé.
      `lat=14.694&lng=-17.447&cursor=${first.nextCursor}`,
      `lat=14.693&lng=-17.447&q=chez&cursor=${first.nextCursor}`,
      `q=chez&country=${COUNTRY}&cursor=${first.nextCursor}`,
    ]) {
      const response = await searchRoute(get(query));
      expect(response.status).toBe(422);
    }
    expect(searchRestaurants).not.toHaveBeenCalled();
  });

  it('classement par nom (zone sans position) : le curseur porte le nom de la dernière ligne', async () => {
    const rows = page(10, { distanceMeters: null });
    searchRestaurants.mockResolvedValueOnce(rows);
    const first = (await (await searchRoute(get(`country=${COUNTRY}`))).json()) as { nextCursor: string };
    searchRestaurants.mockResolvedValueOnce(page(2, { distanceMeters: null }));
    await searchRoute(get(`country=${COUNTRY}&cursor=${first.nextCursor}`));

    expect(searchRestaurants.mock.calls[1]?.[0]).toMatchObject({
      position: null,
      country: COUNTRY,
      after: { delivered: 10, id: rows.at(-1)!.id, name: rows.at(-1)!.name },
    });
  });
});

describe('recherche par nom et par zone', () => {
  it('transmet le nom, le pays, la zone et le quartier, sans position', async () => {
    await searchRoute(get(`q=Chez%20Awa&country=${COUNTRY}&area=${COUNTRY}&neighborhood=Plateau`));

    expect(searchRestaurants.mock.calls[0]?.[0]).toEqual({
      position: null,
      q: 'Chez Awa',
      country: COUNTRY,
      area: COUNTRY,
      neighborhood: 'Plateau',
      limit: 10,
      after: null,
    });
  });

  it('même format de réponse et même plafond de dix que la recherche de proximité', async () => {
    searchRestaurants.mockResolvedValue(page(10, { distanceMeters: null }));
    const body = (await (await searchRoute(get(`q=chez&country=${COUNTRY}&limit=999`))).json()) as { results: unknown[] };

    expect(searchRestaurants.mock.calls[0]?.[0]).toMatchObject({ limit: 10 });
    expect(body.results).toHaveLength(10);
  });
});

describe('localisation approximative par l\'adresse IP (en-têtes de Vercel uniquement)', () => {
  const VERCEL_HEADERS = {
    'x-vercel-ip-latitude': '14.6937',
    'x-vercel-ip-longitude': '-17.4441',
    'x-vercel-ip-city': 'Dakar',
    'x-vercel-ip-country': 'SN',
  };

  it('sur Vercel : position arrondie à deux décimales, AUCUNE distance dans la réponse, jamais de cache partagé', async () => {
    vi.stubEnv('VERCEL', '1');
    searchRestaurants.mockResolvedValue(page(3));

    const response = await searchRoute(get('origin=ip', VERCEL_HEADERS));
    const body = (await response.json()) as {
      results: { distanceMeters: number | null }[];
      approximate: { city: string | null };
    };

    expect(response.status).toBe(200);
    expect(searchRestaurants.mock.calls[0]?.[0]).toMatchObject({ position: { latitude: 14.69, longitude: -17.44 } });
    expect(body.results.every((result) => result.distanceMeters === null)).toBe(true);
    expect(body.approximate).toEqual({ city: 'Dakar' });
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('hors de Vercel : les en-têtes sont ignorés (falsifiables) et la réponse est « introuvable »', async () => {
    const response = await searchRoute(get('origin=ip', VERCEL_HEADERS));

    expect(response.status).toBe(404);
    expect(searchRestaurants).not.toHaveBeenCalled();
  });

  it('sur Vercel mais sans en-têtes de position : « introuvable », jamais une position inventée', async () => {
    vi.stubEnv('VERCEL', '1');
    const response = await searchRoute(get('origin=ip'));

    expect(response.status).toBe(404);
    expect(searchRestaurants).not.toHaveBeenCalled();
  });

  it('un curseur de la localisation approximative ne sert pas pour une recherche ordinaire à la même position', async () => {
    vi.stubEnv('VERCEL', '1');
    searchRestaurants.mockResolvedValueOnce(page(10));
    const first = (await (await searchRoute(get('origin=ip', VERCEL_HEADERS))).json()) as { nextCursor: string };
    expect(first.nextCursor).toBeTruthy();

    const response = await searchRoute(get(`lat=14.69&lng=-17.44&cursor=${first.nextCursor}`));
    expect(response.status).toBe(422);
  });
});

describe('journaux et erreurs', () => {
  it('AUCUNE coordonnée précise dans les journaux (ni la position reçue, ni la position arrondie)', async () => {
    await searchRoute(get('lat=14.693425&lng=-17.446789'));
    await searchRoute(get('lat=14.693425&lng=-17.446789&cursor=invalide'));

    const written = JSON.stringify(logged);
    expect(written).not.toContain('14.693');
    expect(written).not.toContain('17.44');
    expect(written).not.toContain('41.82.10.5');
    expect(logged.some((entry) => entry.event === 'search_served')).toBe(true);
  });

  it('une panne de la base : 500 générique, sans le message de la base', async () => {
    searchRestaurants.mockRejectedValue(new Error('relation "restaurants" does not exist'));
    const response = await searchRoute(get('lat=14.693&lng=-17.447'));
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(text).not.toContain('restaurants');
    expect(JSON.parse(text)).toEqual({ error: { code: 'INTERNAL', errorId: expect.any(String) } });
  });
});
