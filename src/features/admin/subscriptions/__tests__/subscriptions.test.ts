import { createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import fr from '@/messages/fr.json';
import { fakeDb } from '../../__tests__/fake-db';

// Abonnements (prompt 21) : actions manuelles encadrées (motif, permission, journal), filtres et export.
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

const revalidate = vi.fn();
vi.mock('@/lib/cache/restaurant-pages', () => ({ revalidateRestaurantPagesById: revalidate }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => 'client-de-service' }));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ namespace }: { namespace: string }) =>
    createTranslator({ locale: 'fr', messages: fr, namespace: namespace as 'admin' }),
}));

const { manageSubscriptionAction } = await import('../actions/manage-subscription');
const { exportSubscriptionsAction } = await import('../actions/export-subscriptions');
const { listAdminSubscriptions, getAdminSubscription } = await import('../queries/list-subscriptions');
const { parseSubscriptionFilters } = await import('../schemas/subscription-filters');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const RESTAURANT = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';
const REASON = 'Geste commercial après une panne';

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  revalidate.mockReset();
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: RESTAURANT,
    roles: ['admin'],
    supabase: db.client,
  }));
});

const code = (result: { ok: boolean; error?: { code: string } }) => (result.ok ? 'OK' : result.error?.code);

describe('actions manuelles', () => {
  it('prolongation : le nombre de jours et le motif partent à la base', async () => {
    db.answer('rpc.admin_manage_subscription', { data: { ok: true, restaurant_id: RESTAURANT } });

    const result = await manageSubscriptionAction({
      action: 'extend',
      subscriptionId: ID,
      days: 15,
      reason: REASON,
    });

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.rpcs[0]?.args).toEqual({ p_subscription_id: ID, p_action: 'extend', p_reason: REASON, p_days: 15 });
    expect(revalidate).toHaveBeenCalledWith('client-de-service', RESTAURANT);
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({ action: 'admin.subscription_change', outcome: 'success' });
  });

  it.each(['suspend', 'reinstate', 'cancel'] as const)('%s : aucun nombre de jours', async (action) => {
    db.answer('rpc.admin_manage_subscription', { data: { ok: true, restaurant_id: RESTAURANT } });

    await manageSubscriptionAction({ action, subscriptionId: ID, reason: REASON });

    expect(db.rpcs[0]?.args).toEqual({ p_subscription_id: ID, p_action: action, p_reason: REASON });
  });

  it.each([
    ['sans motif', { action: 'cancel', subscriptionId: ID }],
    ['prolongation sans durée', { action: 'extend', subscriptionId: ID, reason: REASON }],
    ['zéro jour', { action: 'extend', subscriptionId: ID, days: 0, reason: REASON }],
    ['plus d’un an', { action: 'extend', subscriptionId: ID, days: 366, reason: REASON }],
    ['jours à virgule', { action: 'extend', subscriptionId: ID, days: 1.5, reason: REASON }],
    ['date choisie par le navigateur', { action: 'suspend', subscriptionId: ID, reason: REASON, expiresAt: '2030' }],
  ])('%s : refusé avant la base', async (_name, input) => {
    expect(code(await manageSubscriptionAction(input))).toBe('VALIDATION');
    expect(db.rpcs).toEqual([]);
  });

  it('transition impossible : rendue telle quelle, rien n’est régénéré', async () => {
    db.answer('rpc.admin_manage_subscription', { data: { ok: false, code: 'invalid_status' } });

    const result = await manageSubscriptionAction({ action: 'reinstate', subscriptionId: ID, reason: REASON });

    expect(result).toEqual({ ok: true, data: { outcome: 'invalid_status' } });
    expect(revalidate).not.toHaveBeenCalled();
  });
});

describe('liste, filtres et fiche', () => {
  it('ignore les filtres invalides', () => {
    expect(parseSubscriptionFilters({ status: 'gratuit', from: 'hier', page: 'x' })).toEqual({
      status: undefined,
      from: undefined,
      to: undefined,
      page: 1,
    });
  });

  it('filtre par statut et par dates d’expiration, 20 par page', async () => {
    db.answer('subscriptions.select', { data: [], count: 45 });

    const result = await listAdminSubscriptions(db.client as never, {
      status: 'active',
      from: '2026-12-01',
      to: '2026-12-31',
      page: 3,
    });

    const [call] = db.to('subscriptions', 'select');
    expect(call?.filters).toEqual([
      ['eq', 'status', 'active'],
      ['gte', 'expires_at', '2026-12-01T00:00:00.000Z'],
      ['lt', 'expires_at', '2027-01-01T00:00:00.000Z'],
    ]);
    expect(call?.range).toEqual([40, 59]);
    expect(result.pageCount).toBe(3);
  });

  it('un identifiant malformé n’interroge pas la base', async () => {
    expect(await getAdminSubscription(db.client as never, 'abc')).toBeNull();
    expect(db.calls).toEqual([]);
  });
});

describe('export CSV des abonnements', () => {
  it('écrit les montants avec les décimales de la devise et trace l’export', async () => {
    db.answer('subscriptions.select', {
      data: [
        {
          id: ID,
          status: 'active',
          restaurant_id: RESTAURANT,
          amount_minor: 2599,
          currency_code: 'GHS',
          started_at: '2026-11-01T08:00:00Z',
          expires_at: '2026-12-01T08:00:00Z',
          last_payment_at: null,
          currencies: { decimals: 2 },
          restaurants: { name: 'Chez Awa ; Dakar' },
        },
      ],
    });

    const result = await exportSubscriptionsAction({ locale: 'fr', query: {} });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.content).toContain('"Chez Awa ; Dakar"');
    expect(result.data.content).toContain('25.99;GHS;2026-11-01;2026-12-01');
    expect(db.rpcs[0]).toMatchObject({ name: 'admin_log_export', args: { p_list: 'subscriptions', p_rows: 1 } });
  });
});
