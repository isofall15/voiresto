import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter } from '@/lib/security/rate-limit';
import { setLogSink } from '@/lib/security/logger';

// API publique des publicités et choix d'UNE publicité (prompt 22) : ciblage, une à la fois, cache privé.
vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({ clientEnv: { NEXT_PUBLIC_SITE_URL: 'https://www.voiresto.com' } }));

let limiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({ requestId: 'req_ads', ip: '41.82.10.5', ipHash: 'd'.repeat(64), origin: null, fetchSite: null }),
}));
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn(async () => true) }));

let rows: unknown[] = [];
const filters: [string, unknown][] = [];
const signed: string[] = [];
vi.mock('@/lib/supabase/public', () => ({
  createPublicClient: () => {
    const chain = {
      select: () => chain,
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return chain;
      },
      limit: () => chain,
      abortSignal: async () => ({ data: rows, error: null }),
    };
    return {
      from: () => chain,
      storage: {
        from: () => ({
          createSignedUrl: async (path: string) => {
            signed.push(path);
            return { data: { signedUrl: `https://exemple.test/sign/${path}` }, error: null };
          },
        }),
      },
    };
  },
}));

const { pickAd } = await import('../queries/pick-ad');
const { adsRoute } = await import('../api/ads-route');

const row = (patch: Record<string, unknown> = {}) => ({
  advertiser_name: 'Annonceur',
  image_path: 'a.webp',
  target_url: 'https://exemple.com/',
  locale: null,
  countries: null,
  ...patch,
});

beforeEach(() => {
  rows = [];
  filters.length = 0;
  signed.length = 0;
  limiter = new MemoryRateLimiter();
  setLogSink(() => {});
});

describe('choix d’une publicité', () => {
  it('une seule, avec une adresse d’image signée', async () => {
    rows = [row({ advertiser_name: 'A' }), row({ advertiser_name: 'B', image_path: 'b.webp' })];

    const ad = await pickAd({ placement: 'home_bottom', locale: 'fr', country: 'SN' }, () => 0.9);

    expect(ad).toEqual({ advertiser: 'B', imageUrl: 'https://exemple.test/sign/b.webp', href: 'https://exemple.com/' });
    expect(filters).toEqual([['placement_code', 'home_bottom']]);
    expect(signed).toEqual(['b.webp']);
  });

  it('respecte le ciblage de langue et de pays, et écarte une adresse dangereuse ou une image absente', async () => {
    rows = [
      row({ locale: 'en' }),
      row({ countries: { iso2: 'ML' } }),
      row({ image_path: null }),
      row({ target_url: 'javascript:alert(1)' }),
    ];

    expect(await pickAd({ placement: 'home_bottom', locale: 'fr', country: 'SN' })).toBeNull();
    expect(signed).toEqual([]);
  });

  it('une publicité ciblée sur le pays du visiteur est montrée', async () => {
    rows = [row({ countries: { iso2: 'SN' }, locale: 'fr' })];

    expect(await pickAd({ placement: 'search_bottom', locale: 'fr', country: 'SN' })).not.toBeNull();
  });
});

const get = (query: string) => new Request(`https://www.voiresto.com/api/ads?${query}`);

describe('GET /api/ads', () => {
  it('répond sans cookie, avec un cache propre au navigateur du visiteur', async () => {
    rows = [row()];

    const response = await adsRoute(get('placement=home_bottom&locale=fr'));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=300');
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(((await response.json()) as { ad: { advertiser: string } }).ad.advertiser).toBe('Annonceur');
  });

  it.each(['placement=ailleurs&locale=fr', 'placement=home_bottom&locale=wo', 'placement=home_bottom&locale=fr&x=1', ''])(
    'refuse « %s »',
    async (query) => {
      const response = await adsRoute(get(query));
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
    },
  );
});
