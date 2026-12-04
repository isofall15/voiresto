import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from '../../__tests__/fake-db';

// Mises en avant vues par l'administration (prompt 22). La base décide de l'éligibilité et journalise (pgTAP 37).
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

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const { sponsorshipState, canBeEnded } = await import('../services/sponsorship-state');
const { listSponsorships } = await import('../queries/list-sponsorships');
const { candidateQuery, findCandidates } = await import('../queries/find-candidates');
const { grantSponsorshipAction, endSponsorshipAction } = await import('../actions/manage-sponsorship');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const OTHER = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: OTHER,
    roles: ['admin'],
    supabase: db.client,
  }));
});
const NOW = Date.parse('2026-12-10T12:00:00.000Z');

describe('état affiché', () => {
  it.each([
    ['active', '2026-12-01', '2026-12-31', 'running'],
    ['active', '2026-12-15', '2027-01-15', 'scheduled'],
    ['active', '2026-11-01', '2026-12-01', 'ended'],
    ['pending', '2026-12-01', '2026-12-31', 'pending'],
    ['canceled', '2026-12-01', '2026-12-31', 'canceled'],
  ] as const)('%s du %s au %s : %s', (status, from, to, expected) => {
    expect(sponsorshipState(status, `${from}T00:00:00Z`, `${to}T00:00:00Z`, NOW)).toBe(expected);
  });

  it('seules les mises en avant en attente, à venir ou en cours s’arrêtent', () => {
    expect(['pending', 'scheduled', 'running'].every((state) => canBeEnded(state as 'running'))).toBe(true);
    expect(canBeEnded('ended')).toBe(false);
    expect(canBeEnded('canceled')).toBe(false);
  });
});

const row = {
  id: ID,
  restaurant_id: OTHER,
  restaurant_name: 'Chez Awa',
  restaurant_slug: 'chez-awa',
  status: 'active',
  starts_at: '2026-12-01T00:00:00Z',
  ends_at: '2027-01-01T00:00:00Z',
  offered: true,
  total_count: 41,
};

describe('liste et recherche', () => {
  it('passe par la fonction réservée, page par page', async () => {
    db.answer('rpc.admin_list_sponsorships', { data: [row] });

    const result = await listSponsorships(db.client as never, 3, NOW);

    expect(db.rpcs).toEqual([{ name: 'admin_list_sponsorships', args: { p_limit: 20, p_offset: 40 } }]);
    expect(result).toMatchObject({ total: 41, page: 3, pageCount: 3 });
    expect(result.sponsorships[0]).toMatchObject({ restaurantName: 'Chez Awa', state: 'running', offered: true });
    expect(db.calls).toEqual([]);
  });

  it('un nom trop court ou trop long n’est pas cherché', () => {
    expect(candidateQuery('  ab ')).toBeNull();
    expect(candidateQuery('x'.repeat(61))).toBeNull();
    expect(candidateQuery('  Chez   Awa ')).toBe('Chez Awa');
  });

  it('les restaurants proposés viennent de la recherche réservée à l’administration (visibles seulement)', async () => {
    db.answer('rpc.admin_find_sponsorship_candidates', { data: [{ id: OTHER, name: 'Chez Awa', slug: 'chez-awa' }] });

    expect(await findCandidates(db.client as never, 'Chez Awa')).toEqual([
      { id: OTHER, name: 'Chez Awa', slug: 'chez-awa' },
    ]);
    expect(db.rpcs[0]).toEqual({ name: 'admin_find_sponsorship_candidates', args: { p_query: 'Chez Awa', p_limit: 10 } });
  });
});

describe('offrir et arrêter', () => {
  it('sans motif suffisant, rien ne part', async () => {
    const result = await grantSponsorshipAction({ restaurantId: ID, reason: 'ok' });
    expect(result.ok ? 'OK' : result.error.code).toBe('VALIDATION');
    expect(db.rpcs).toEqual([]);
  });

  it('transmet le motif et journalise', async () => {
    db.answer('rpc.admin_grant_sponsorship', { data: { ok: true } });

    const result = await grantSponsorshipAction({ restaurantId: ID, reason: '  Geste commercial ' });

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.rpcs).toEqual([
      { name: 'admin_grant_sponsorship', args: { p_restaurant_id: ID, p_reason: 'Geste commercial' } },
    ]);
    expect(auditLog.mock.calls.at(-1)?.[0]).toMatchObject({
      action: 'admin.sponsorship_change',
      resourceType: 'restaurant',
      resourceId: ID,
    });
  });

  it('restitue le refus de la base (restaurant non éligible, déjà arrêtée)', async () => {
    db.answer('rpc.admin_grant_sponsorship', { data: { ok: false, code: 'not_eligible' } });
    db.answer('rpc.admin_end_sponsorship', { data: { ok: false, code: 'invalid_status' } });

    expect(await grantSponsorshipAction({ restaurantId: ID, reason: 'Geste commercial' })).toEqual({
      ok: true,
      data: { outcome: 'not_eligible' },
    });
    expect(await endSponsorshipAction({ sponsorshipId: ID, reason: 'Demande du client' })).toEqual({
      ok: true,
      data: { outcome: 'invalid_status' },
    });
  });
});
