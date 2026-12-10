import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { setLogSink } from '@/lib/security/logger';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com' },
}));

let limiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_health',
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

const check = vi.fn();
vi.mock('../services/health-check', () => ({ healthChecker: { check } }));

const { healthRoute } = await import('../api/health-route');

const get = (query = '') => new Request(`https://www.nearesto.com/api/health${query}`);

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  check.mockReset().mockResolvedValue('ok');
  setLogSink(() => undefined);
});

describe('GET /api/health : réponse minimale', () => {
  it('répond 200 et { status: "ok" } quand la base répond, jamais en cache', async () => {
    const response = await healthRoute(get());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('répond 503 et { status: "degraded" } quand la base ne répond pas', async () => {
    check.mockResolvedValue('degraded');

    const response = await healthRoute(get());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'degraded' });
  });

  it('ne divulgue AUCUN détail : le corps ne contient que « status », rien dans les en-têtes qui trahisse la pile', async () => {
    for (const status of ['ok', 'degraded']) {
      check.mockResolvedValue(status);
      const response = await healthRoute(get());
      const text = await response.clone().text();

      expect(Object.keys(await response.json() as object)).toEqual(['status']);
      expect(text.length).toBeLessThan(40);
      for (const forbidden of ['supabase', 'postgres', 'version', 'redis', 'upstash', 'vercel', 'next', 'error', 'stack', 'env']) {
        expect(text.toLowerCase()).not.toContain(forbidden);
      }
      for (const header of ['x-powered-by', 'server', 'x-vercel-id']) {
        expect(response.headers.get(header)).toBeNull();
      }
    }
  });

  it('refuse tout paramètre (schéma strict vide) sans rien révéler', async () => {
    const response = await healthRoute(get('?debug=1'));

    expect(response.status).toBe(422);
    expect(check).not.toHaveBeenCalled();
    const body = await response.text();
    expect(body).not.toContain('debug');
  });

  it('est limitée par adresse IP (429 avec attente), sans interroger la base une fois la limite atteinte', async () => {
    const { limit } = RATE_LIMIT_RULES.health;
    for (let index = 0; index < limit; index += 1) expect((await healthRoute(get())).status).toBe(200);
    check.mockClear();

    const refused = await healthRoute(get());

    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).not.toBeNull();
    expect(check).not.toHaveBeenCalled();
  });

  it('une règle de limitation en mode ouvert : une panne du limiteur ne fait pas croire que le site est en panne', () => {
    expect(RATE_LIMIT_RULES.health.failureMode).toBe('open');
  });
});
