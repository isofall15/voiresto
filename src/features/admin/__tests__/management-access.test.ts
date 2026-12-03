import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, UnauthenticatedError } from '@/lib/security/errors';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from './fake-db';

// Matrice d'accès de la phase 21 : chaque ACTION d'administration exige SA permission avant toute lecture ou écriture, et
// chaque PAGE la demande avant de lire quoi que ce soit. Les refus réels par rôle sont éprouvés sur la base
// (supabase/tests/database/35-admin-management.test.sql) et dans le navigateur (tests/e2e/admin-management.spec.ts).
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
  requireAdmin: vi.fn(),
  requirePermission,
  assertRestaurantOwnership: vi.fn(),
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const requireAdminOrRedirect = vi.fn();
vi.mock('@/lib/security/admin-page-guard', () => ({ requireAdminOrRedirect }));
vi.mock('@/i18n/request-locale', () => ({ requireLocale: async () => 'fr' }));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(), getFormatter: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  Link: () => null,
  redirect: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => '/',
  getPathname: () => '/fr/admin',
}));
vi.mock('@/lib/cache/restaurant-pages', () => ({ revalidateRestaurantPagesById: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/payments/registry', () => ({ getRegistry: vi.fn() }));
vi.mock('../services/search-memory', () => ({ recallSearch: vi.fn(async () => ''), rememberSearch: vi.fn() }));

const reads = vi.hoisted(() => ({
  listRestaurants: vi.fn(),
  getRestaurantDetail: vi.fn(),
  getRestaurantMenus: vi.fn(),
  getUnitChain: vi.fn(),
  listQueue: vi.fn(),
  listSubscriptions: vi.fn(),
  getSubscription: vi.fn(),
  listPayments: vi.fn(),
  getPayment: vi.fn(),
  getStatistics: vi.fn(),
  holds: vi.fn(),
  geography: vi.fn(),
}));
vi.mock('../queries/held-permissions', () => ({ holds: reads.holds }));
vi.mock('@/features/geography/queries/geography-reads', () => ({ listGeoCountries: reads.geography }));
vi.mock('../restaurants/queries/list-restaurants', () => ({
  listRestaurants: reads.listRestaurants,
  restaurantQuery: vi.fn(),
}));
vi.mock('../restaurants/queries/get-restaurant', () => ({ getRestaurantDetail: reads.getRestaurantDetail }));
vi.mock('../restaurants/queries/get-restaurant-menus', () => ({ getRestaurantMenus: reads.getRestaurantMenus }));
vi.mock('../restaurants/queries/get-unit-chain', () => ({ getUnitChain: reads.getUnitChain }));
vi.mock('../moderation/queries/list-queue', () => ({ listQueue: reads.listQueue }));
vi.mock('../subscriptions/queries/list-subscriptions', () => ({
  listAdminSubscriptions: reads.listSubscriptions,
  getAdminSubscription: reads.getSubscription,
  subscriptionQuery: vi.fn(),
}));
vi.mock('../payments/queries/list-payments', () => ({
  listAdminPayments: reads.listPayments,
  getAdminPayment: reads.getPayment,
  paymentQuery: vi.fn(),
}));
vi.mock('../stats/queries/get-statistics', () => ({ getStatistics: reads.getStatistics }));

const { suspendRestaurantAction, deactivateRestaurantAction, activateRestaurantAction } = await import(
  '../restaurants/actions/set-restaurant-status'
);
const { setContentBlockAction } = await import('../restaurants/actions/set-content-block');
const { exportRestaurantsAction } = await import('../restaurants/actions/export-restaurants');
const { searchRestaurantsAction } = await import('../restaurants/actions/search-restaurants');
const { reviewItemAction } = await import('../moderation/actions/review-item');
const { attachLocalityAction } = await import('../moderation/actions/attach-locality');
const { manageSubscriptionAction } = await import('../subscriptions/actions/manage-subscription');
const { exportSubscriptionsAction } = await import('../subscriptions/actions/export-subscriptions');
const { refundPaymentAction } = await import('../payments/actions/refund-payment');
const { exportPaymentsAction } = await import('../payments/actions/export-payments');
const { searchPaymentsAction } = await import('../payments/actions/search-payments');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const REASON = 'Contenu contraire aux règles';
const exportInput = { locale: 'fr', query: {} };

type Run = () => Promise<{ ok: boolean; error?: { code: string } }>;

const ACTIONS: [string, Run, string, boolean][] = [
  ['suspendre un restaurant', () => suspendRestaurantAction({ restaurantId: ID, reason: REASON }), 'restaurants:suspend', true],
  ['désactiver un restaurant', () => deactivateRestaurantAction({ restaurantId: ID, reason: REASON }), 'restaurants:deactivate', true],
  ['réactiver un restaurant', () => activateRestaurantAction({ restaurantId: ID, reason: REASON }), 'restaurants:activate', true],
  ['désactiver un menu', () => setContentBlockAction({ kind: 'menu', id: ID, blocked: true, reason: REASON }), 'menus:moderate', true],
  ['modérer', () => reviewItemAction({ decision: 'approve', kind: 'photo', id: ID }), 'restaurants:moderate', true],
  ['rattacher une localité', () => attachLocalityAction({ restaurantId: ID, unitId: ID, reason: REASON }), 'restaurants:moderate', true],
  ['gérer un abonnement', () => manageSubscriptionAction({ action: 'suspend', subscriptionId: ID, reason: REASON }), 'subscriptions:manage', true],
  ['rembourser', () => refundPaymentAction({ paymentId: ID, reason: REASON }), 'payments:refund', true],
  ['exporter les restaurants', () => exportRestaurantsAction(exportInput), 'exports:create', true],
  ['exporter les abonnements', () => exportSubscriptionsAction(exportInput), 'exports:create', true],
  ['exporter les paiements', () => exportPaymentsAction(exportInput), 'exports:create', true],
];

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  requirePermission.mockReset();
  requireAdminOrRedirect.mockReset();
  Object.values(reads).forEach((read) => read.mockReset());
});

describe('actions : sans la permission, rien n’est lu ni écrit', () => {
  it.each(ACTIONS)('%s : visiteur refusé', async (_name, run) => {
    requirePermission.mockRejectedValue(new UnauthenticatedError('Session absente'));

    const result = await run();

    expect(result.ok).toBe(false);
    expect(db.calls).toEqual([]);
    expect(db.rpcs).toEqual([]);
  });

  it.each(ACTIONS)('%s : refusée (restaurateur ou administrateur sans la permission) et tracée', async (_name, run, permission) => {
    requirePermission.mockRejectedValue(new ForbiddenError('Permission manquante'));

    const result = await run();

    expect(result.ok ? 'OK' : result.error?.code).toBe('FORBIDDEN');
    expect(requirePermission).toHaveBeenCalledWith(permission);
    expect(db.calls).toEqual([]);
    expect(db.rpcs).toEqual([]);
    expect(auditLog.mock.calls.map(([entry]) => entry.outcome)).toEqual(['denied']);
  });

  it.each([
    ['restaurants', searchRestaurantsAction, 'restaurants:read_all'],
    ['paiements', searchPaymentsAction, 'payments:read_all'],
  ])('recherche des %s : refusée sans « %s »', async (_name, action, permission) => {
    requirePermission.mockRejectedValue(new ForbiddenError('Permission manquante'));
    const form = new FormData();
    form.set('locale', 'fr');

    await expect(action(form)).rejects.toThrow('FORBIDDEN');
    expect(requirePermission).toHaveBeenCalledWith(permission);
  });
});

const PAGES: [string, string, string][] = [
  ['liste des restaurants', 'restaurants/page', 'restaurants:read_all'],
  ['fiche d’un restaurant', 'restaurants/[id]/page', 'restaurants:read_all'],
  ['menus d’un restaurant', 'restaurants/[id]/menus/page', 'menus:read_all'],
  ['modération', 'moderation/page', 'restaurants:moderate'],
  ['liste des abonnements', 'subscriptions/page', 'subscriptions:read_all'],
  ['fiche d’un abonnement', 'subscriptions/[id]/page', 'subscriptions:read_all'],
  ['liste des paiements', 'payments/page', 'payments:read_all'],
  ['détail d’un paiement', 'payments/[id]/page', 'payments:read_all'],
  ['statistiques', 'stats/page', 'stats:read'],
];

const modules = import.meta.glob<{ default: (props: unknown) => Promise<unknown> }>(
  '../../../app/*locale*/*admin*/admin/*console*/**/page.tsx',
);

describe('pages : la permission précise est vérifiée avant toute lecture', () => {
  it.each(PAGES)('%s', async (_name, path, permission) => {
    const key = Object.keys(modules).find((file) => file.endsWith(`(console)/${path}.tsx`));
    expect(key, path).toBeDefined();
    const page = await modules[key as string]!();
    const refused = new Error('introuvable');
    requireAdminOrRedirect.mockRejectedValue(refused);

    await expect(
      page.default({ params: Promise.resolve({ locale: 'fr', id: ID }), searchParams: Promise.resolve({}) }),
    ).rejects.toBe(refused);

    expect(requireAdminOrRedirect).toHaveBeenCalledWith('fr', permission);
    for (const read of Object.values(reads)) expect(read).not.toHaveBeenCalled();
  });
});
