import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from '../../__tests__/fake-db';

// Modération (prompt 21) : approuver, rejeter avec motif, rattacher une localité, et les files à vérifier.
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

const signStoragePaths = vi.fn(async () => new Map([['r/mini.webp', 'https://exemple.test/signee']]));
vi.mock('@/features/restaurant-photos/queries/photo-views', () => ({ signStoragePaths }));
vi.mock('@/features/restaurant-photos/services/register-photo', () => ({
  RESTAURANT_PHOTOS_BUCKET: 'restaurant-photos',
}));

const { reviewItemAction } = await import('../actions/review-item');
const { attachLocalityAction } = await import('../actions/attach-locality');
const { listQueue } = await import('../queries/list-queue');
const { parseQueueFilters } = await import('../schemas/queue');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const UNIT = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';
const REASON = 'Photo qui ne montre pas le restaurant';

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  revalidate.mockReset();
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: UNIT,
    roles: ['admin'],
    supabase: db.client,
  }));
});

const code = (result: { ok: boolean; error?: { code: string } }) => (result.ok ? 'OK' : result.error?.code);

describe('approuver ou rejeter', () => {
  it.each(['restaurant', 'manual_locality', 'photo', 'description'] as const)(
    'approuver (%s) : aucun motif envoyé, pages régénérées, tracé',
    async (kind) => {
      db.answer('rpc.admin_review_item', { data: { ok: true, restaurant_id: ID } });

      const result = await reviewItemAction({ decision: 'approve', kind, id: ID });

      expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
      expect(db.rpcs[0]?.args).toEqual({ p_kind: kind, p_id: ID, p_decision: 'approve' });
      expect(revalidate).toHaveBeenCalledWith('client-de-service', ID);
      expect(auditLog.mock.calls[0]?.[0]).toMatchObject({ action: 'admin.review_item', outcome: 'success' });
    },
  );

  it('rejeter : le motif part avec la décision', async () => {
    db.answer('rpc.admin_review_item', { data: { ok: true, restaurant_id: ID } });

    await reviewItemAction({ decision: 'reject', kind: 'photo', id: ID, reason: REASON });

    expect(db.rpcs[0]?.args).toEqual({ p_kind: 'photo', p_id: ID, p_decision: 'reject', p_reason: REASON });
  });

  it.each([
    ['rejet sans motif', { decision: 'reject', kind: 'photo', id: ID }],
    ['approbation avec motif', { decision: 'approve', kind: 'photo', id: ID, reason: REASON }],
    ['nature inconnue', { decision: 'approve', kind: 'menu', id: ID }],
    ['décision inconnue', { decision: 'delete', kind: 'photo', id: ID, reason: REASON }],
  ])('%s : refusé avant la base', async (_name, input) => {
    expect(code(await reviewItemAction(input))).toBe('VALIDATION');
    expect(db.rpcs).toEqual([]);
  });

  it('rejeter une fiche sans le droit de suspendre : refus de la base, tracé', async () => {
    db.answer('rpc.admin_review_item', { error: { code: '42501' } });

    const result = await reviewItemAction({ decision: 'reject', kind: 'restaurant', id: ID, reason: REASON });

    expect(code(result)).toBe('FORBIDDEN');
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({ action: 'admin.review_item', outcome: 'denied' });
    expect(revalidate).not.toHaveBeenCalled();
  });
});

describe('rattacher une localité saisie à la main', () => {
  it('envoie l’unité officielle et le motif', async () => {
    db.answer('rpc.admin_attach_locality', { data: { ok: true } });

    const result = await attachLocalityAction({ restaurantId: ID, unitId: UNIT, reason: REASON });

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.rpcs[0]?.args).toEqual({ p_restaurant_id: ID, p_unit_id: UNIT, p_reason: REASON });
    expect(revalidate).toHaveBeenCalledWith('client-de-service', ID);
  });

  it('unité d’un autre pays : le résultat est rendu tel quel', async () => {
    db.answer('rpc.admin_attach_locality', { data: { ok: false, code: 'invalid_unit' } });

    const result = await attachLocalityAction({ restaurantId: ID, unitId: UNIT, reason: REASON });

    expect(result).toEqual({ ok: true, data: { outcome: 'invalid_unit' } });
    expect(revalidate).not.toHaveBeenCalled();
  });
});

describe('files à vérifier', () => {
  it('nature et page invalides : file des fiches, première page', () => {
    expect(parseQueueFilters({ kind: 'tout', page: '0' })).toEqual({ kind: 'restaurant', page: 1 });
    expect(parseQueueFilters({ kind: 'photo', page: '3' })).toEqual({ kind: 'photo', page: 3 });
  });

  it.each([
    ['restaurant', ['is', 'reviewed_at', null]],
    ['manual_locality', ['is', 'manual_locality_reviewed_at', null]],
    ['description', ['is', 'description_reviewed_at', null]],
  ] as const)('file « %s » : seulement ce qui n’est pas encore vérifié, 20 par page', async (kind, pending) => {
    db.answer('restaurants.select', {
      data: [
        {
          id: ID,
          name: 'Chez Awa',
          country_id: UNIT,
          created_at: '2026-12-01T00:00:00Z',
          neighborhood: 'Médina',
          description: 'Cuisine maison',
          manual_locality: 'Keur Massar',
          manual_locality_flagged_at: '2026-12-02T00:00:00Z',
        },
      ],
      count: 21,
    });

    const result = await listQueue(db.client as never, { kind, page: 2 });

    const [call] = db.to('restaurants', 'select');
    expect(call?.filters).toContainEqual(pending);
    expect(call?.range).toEqual([20, 39]);
    expect(result).toMatchObject({ page: 2, pageCount: 2, total: 21 });
    const text = { restaurant: 'Médina', manual_locality: 'Keur Massar', description: 'Cuisine maison' }[kind];
    expect(result.items[0]).toMatchObject({ id: ID, restaurantId: ID, text });
  });

  it('file des photos : adresse signée de la miniature, brouillons et archives exclus', async () => {
    db.answer('restaurant_photos.select', {
      data: [
        {
          id: UNIT,
          storage_path: 'r/grande.webp',
          thumbnail_path: 'r/mini.webp',
          alt_text: 'La salle',
          created_at: '2026-12-01T00:00:00Z',
          restaurants: { id: ID, name: 'Chez Awa', country_id: UNIT },
        },
      ],
      count: 1,
    });

    const result = await listQueue(db.client as never, { kind: 'photo', page: 1 });

    expect(db.to('restaurant_photos', 'select')[0]?.filters).toContainEqual([
      'not',
      'restaurants.status',
      'in',
      '(draft,archived)',
    ]);
    expect(signStoragePaths).toHaveBeenCalledWith(db.client, 'restaurant-photos', ['r/mini.webp']);
    expect(result.items[0]).toMatchObject({
      id: UNIT,
      restaurantId: ID,
      photo: { url: 'https://exemple.test/signee', alt: 'La salle' },
    });
  });
});
