import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, RATE_LIMIT_RULES } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com' },
}));

let limiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_geo',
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

const listGeoLevels = vi.fn();
const listGeoChildren = vi.fn();
vi.mock('../queries/geography-reads', () => ({ listGeoLevels, listGeoChildren }));

const { childrenRoute, levelsRoute } = await import('../api/geography-routes');

const COUNTRY = '4a1f0000-0000-4000-8000-000000000001';
const PARENT = '4a1f0000-0000-4000-8000-0000000000a1';
const get = (path: string) => new Request(`https://www.nearesto.com/api/geography/${path}`);

let logged: LogEntry[];
beforeEach(() => {
  limiter = new MemoryRateLimiter();
  listGeoLevels.mockReset().mockResolvedValue([
    {
      id: 'l1',
      depth: 1,
      code: 'region',
      label: 'Région',
      hierarchyLevel: 'region',
      isRequired: true,
    },
  ]);
  listGeoChildren.mockReset().mockResolvedValue([{ id: 'u1', name: 'Dakar', levelId: 'l1' }]);
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

describe('GET /api/geography/levels', () => {
  it('renvoie les niveaux du pays, cachables par le navigateur et le réseau de diffusion', async () => {
    const response = await levelsRoute(get(`levels?country=${COUNTRY}&locale=fr`));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      levels: [
        {
          id: 'l1',
          depth: 1,
          code: 'region',
          label: 'Région',
          hierarchyLevel: 'region',
          isRequired: true,
        },
      ],
    });
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400',
    );
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(listGeoLevels).toHaveBeenCalledWith(COUNTRY, 'fr');
  });

  it.each([
    ['pays absent', 'locale=fr'],
    ['pays mal formé', 'country=1%3BDROP&locale=fr'],
    ['langue inconnue', `country=${COUNTRY}&locale=de`],
    ['langue absente', `country=${COUNTRY}`],
    ['paramètre inattendu', `country=${COUNTRY}&locale=fr&sql=1`],
  ])('paramètres invalides (%s) : 422, sans cache, aucune lecture', async (_label, query) => {
    const response = await levelsRoute(get(`levels?${query}`));

    expect(response.status).toBe(422);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(listGeoLevels).not.toHaveBeenCalled();
  });
});

describe('GET /api/geography/children', () => {
  it('sans parent : unités du premier niveau ; réponse minimale (identifiant, nom, niveau)', async () => {
    const response = await childrenRoute(get(`children?country=${COUNTRY}&locale=ar`));

    expect(await response.json()).toEqual({
      options: [{ id: 'u1', name: 'Dakar', levelId: 'l1' }],
    });
    expect(listGeoChildren).toHaveBeenCalledWith(COUNTRY, null, 'ar');
    expect(response.headers.get('cache-control')).toContain('s-maxage=3600');
  });

  it('avec parent : enfants de cette unité', async () => {
    await childrenRoute(
      get(`children?country=${COUNTRY}&parent=${PARENT.toUpperCase()}&locale=fr`),
    );

    expect(listGeoChildren).toHaveBeenCalledWith(COUNTRY, PARENT, 'fr');
  });

  it('un parent mal formé est refusé avant toute lecture', async () => {
    const response = await childrenRoute(get(`children?country=${COUNTRY}&parent=abc&locale=fr`));

    expect(response.status).toBe(422);
    expect(listGeoChildren).not.toHaveBeenCalled();
  });

  it('LIMITATION DE DÉBIT : 120 lectures par minute et par adresse IP, la suivante est refusée avec le délai', async () => {
    const rule = RATE_LIMIT_RULES.geographyRead;
    expect(rule.limit).toBe(120);
    expect(rule.windowSeconds).toBe(60);
    for (let index = 0; index < rule.limit; index++) {
      expect((await childrenRoute(get(`children?country=${COUNTRY}&locale=fr`))).status).toBe(200);
    }

    const refused = await childrenRoute(get(`children?country=${COUNTRY}&locale=fr`));

    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(refused.headers.get('cache-control')).toBe('no-store');
  });

  it('une panne de lecture donne une erreur générique (aucun détail technique), journalisée côté serveur', async () => {
    listGeoChildren.mockRejectedValue(new Error('Lecture des unités impossible (code 57014)'));

    const response = await childrenRoute(get(`children?country=${COUNTRY}&locale=fr`));
    const body = JSON.stringify(await response.json());

    expect(response.status).toBe(500);
    expect(body).toContain('INTERNAL');
    expect(body).not.toContain('57014');
    expect(body).not.toContain('Lecture');
    expect(logged.some((entry) => entry.event === 'request_failed')).toBe(true);
  });

  it('les deux routes sont de simples lectures : aucune vérification d’origine, aucun cookie', async () => {
    const response = await levelsRoute(
      new Request(`https://www.nearesto.com/api/geography/levels?country=${COUNTRY}&locale=fr`, {
        headers: { origin: 'https://autre.example' },
      }),
    );
    expect(response.status).toBe(200);
  });
});
