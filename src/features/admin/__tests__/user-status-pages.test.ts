import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from './fake-db';

// Suspendre un compte masque ses restaurants (prompt 21) : leurs pages publiques sont régénérées aussitôt.
vi.mock('server-only', () => ({}));

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

const requirePermission = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission,
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn(async () => true) }));
const revalidate = vi.fn();
vi.mock('@/lib/cache/restaurant-pages', () => ({ revalidateRestaurantPages: revalidate }));

const { setUserActiveAction } = await import('../users/actions/set-user-active');

const ADMIN = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const OWNER = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  revalidate.mockReset();
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: ADMIN,
    roles: ['superadmin'],
    supabase: db.client,
  }));
  db.answer('profiles.update', { data: [{ id: OWNER }] });
});

describe('suspension d’un compte et pages publiques', () => {
  it.each([false, true])('compte actif = %s : chaque restaurant du compte est régénéré', async (active) => {
    db.answer('rpc.admin_owner_restaurant_slugs', { data: ['chez-awa', 'le-baobab'] });

    const result = await setUserActiveAction({ userId: OWNER, active });

    expect(result.ok).toBe(true);
    expect(db.rpcs).toEqual([{ name: 'admin_owner_restaurant_slugs', args: { p_user_id: OWNER } }]);
    expect(revalidate.mock.calls.map(([slug]) => slug)).toEqual(['chez-awa', 'le-baobab']);
  });

  it('une panne de régénération ne fait pas échouer l’action : le compte est déjà modifié', async () => {
    db.answer('rpc.admin_owner_restaurant_slugs', { error: { code: 'XX000' } });

    const result = await setUserActiveAction({ userId: OWNER, active: false });

    expect(result).toEqual({ ok: true, data: { status: 'suspended' } });
    expect(revalidate).not.toHaveBeenCalled();
  });
});
