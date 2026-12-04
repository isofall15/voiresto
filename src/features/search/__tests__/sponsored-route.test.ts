import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink } from '@/lib/security/logger';
import { MemoryRateLimiter } from '@/lib/security/rate-limit';

// Recherche et place sponsorisée (prompt 22) : demandée pour une position précise, jamais pour une position
// approximative déduite de la connexion.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({ clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.voiresto.com' } }));
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => new MemoryRateLimiter(),
  getRequestContext: async () => ({ requestId: 'req_s', ip: '41.82.10.5', ipHash: 'd'.repeat(64), origin: null, fetchSite: null }),
}));
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn(async () => true) }));
const searchRestaurants = vi.fn(async () => []);
vi.mock('../queries/search-restaurants', () => ({ searchRestaurants }));
const readApproximateLocation = vi.fn();
vi.mock('@/lib/security/client-geo', () => ({ readApproximateLocation }));

const { searchRoute } = await import('../api/search-route');
const get = (query: string) => new Request(`https://www.voiresto.com/api/search?${query}`);
const asked = () => (searchRestaurants.mock.calls[0] as unknown[] | undefined)?.[0] as { withSponsored?: boolean };

beforeEach(() => {
  searchRestaurants.mockClear();
  setLogSink(() => {});
  readApproximateLocation.mockReset().mockReturnValue({ latitude: 14.7, longitude: -17.4, city: 'Dakar', country: 'SN' });
});

describe('GET /api/search et place sponsorisée', () => {
  it('position précise : demandée', async () => {
    await searchRoute(get('lat=14.693&lng=-17.447'));
    expect(asked().withSponsored).toBe(true);
  });

  it('position approximative : jamais demandée', async () => {
    await searchRoute(get('origin=ip'));
    expect(asked()).not.toHaveProperty('withSponsored');
  });

  it('recherche par nom sans position : jamais demandée', async () => {
    await searchRoute(get('q=Chez%20Awa&country=4a1f0000-0000-4000-8000-000000000001'));
    expect(asked()).not.toHaveProperty('withSponsored');
  });
});
