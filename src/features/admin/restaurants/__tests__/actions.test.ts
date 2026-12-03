import { createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import fr from '@/messages/fr.json';
import { fakeDb } from '../../__tests__/fake-db';

// Restaurants (prompt 21) : actions de statut, désactivation d'un menu et export. La base fait les contrôles (pgTAP 35) ;
// ici, ce que l'application lui envoie, ce qu'elle fait de sa réponse et ce que le fichier exporté contient.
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
const recallSearch = vi.fn(async () => '');
vi.mock('../../services/search-memory', () => ({ recallSearch, rememberSearch: vi.fn() }));

const { suspendRestaurantAction, deactivateRestaurantAction, activateRestaurantAction } = await import(
  '../actions/set-restaurant-status'
);
const { setContentBlockAction } = await import('../actions/set-content-block');
const { exportRestaurantsAction } = await import('../actions/export-restaurants');
const { listRestaurants, restaurantQuery } = await import('../queries/list-restaurants');
const { parseRestaurantFilters } = await import('../schemas/restaurant-filters');

const ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const OTHER = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';
const REASON = 'Photos sans rapport avec le restaurant';

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  revalidate.mockReset();
  recallSearch.mockReset().mockResolvedValue('');
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: OTHER,
    roles: ['admin'],
    supabase: db.client,
  }));
});

const audited = () => auditLog.mock.calls.map(([entry]) => [entry.action, entry.outcome]);
const code = (result: { ok: boolean; error?: { code: string } }) => (result.ok ? 'OK' : result.error?.code);

describe('suspendre, désactiver, réactiver', () => {
  it.each([
    ['suspend', suspendRestaurantAction],
    ['deactivate', deactivateRestaurantAction],
    ['activate', activateRestaurantAction],
  ] as const)('%s : envoie le motif à la base, régénère les pages et trace', async (action, run) => {
    db.answer('rpc.admin_set_restaurant_status', { data: { ok: true, status: 'suspended', visible: false } });

    const result = await run({ restaurantId: ID, reason: `  ${REASON}  ` });

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.rpcs).toEqual([
      {
        name: 'admin_set_restaurant_status',
        args: { p_restaurant_id: ID, p_action: action, p_reason: REASON },
      },
    ]);
    expect(revalidate).toHaveBeenCalledWith('client-de-service', ID);
    expect(audited()).toEqual([[`admin.restaurant_${action}`, 'success']]);
  });

  it('transition refusée par la base : le résultat est rendu, rien n’est régénéré', async () => {
    db.answer('rpc.admin_set_restaurant_status', { data: { ok: false, code: 'subscription_expired' } });

    const result = await activateRestaurantAction({ restaurantId: ID, reason: REASON });

    expect(result).toEqual({ ok: true, data: { outcome: 'subscription_expired' } });
    expect(revalidate).not.toHaveBeenCalled();
  });

  it.each([
    ['absent', {}],
    ['trop court', { reason: 'non' }],
    ['fait d’espaces', { reason: '          ' }],
    ['avec une balise', { reason: '<b>motif</b> interdit' }],
    ['trop long', { reason: 'a'.repeat(501) }],
  ])('motif %s : refusé, rien n’est envoyé à la base', async (_name, extra) => {
    const result = await suspendRestaurantAction({ restaurantId: ID, ...extra });

    expect(code(result)).toBe('VALIDATION');
    expect(db.rpcs).toEqual([]);
  });

  it('refuse tout champ inattendu (statut ou visibilité venus du navigateur)', async () => {
    const result = await suspendRestaurantAction({ restaurantId: ID, reason: REASON, visible: true });

    expect(code(result)).toBe('VALIDATION');
    expect(db.rpcs).toEqual([]);
  });

  it('refus de la base : traduit en refus et tracé', async () => {
    db.answer('rpc.admin_set_restaurant_status', { error: { code: '42501' } });

    expect(code(await suspendRestaurantAction({ restaurantId: ID, reason: REASON }))).toBe('FORBIDDEN');
    expect(audited()).toEqual([['admin.restaurant_suspend', 'denied']]);
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('réponse inconnue de la base : erreur générique, jamais « réussi »', async () => {
    db.answer('rpc.admin_set_restaurant_status', { data: { ok: false, code: 'surprise' } });

    expect((await suspendRestaurantAction({ restaurantId: ID, reason: REASON })).ok).toBe(false);
    expect(revalidate).not.toHaveBeenCalled();
  });
});

describe('désactiver ou rétablir un menu', () => {
  it('envoie le motif et régénère les pages du restaurant rendu par la base', async () => {
    db.answer('rpc.admin_set_content_block', { data: { ok: true, restaurant_id: ID } });

    const result = await setContentBlockAction({ kind: 'category', id: OTHER, blocked: true, reason: REASON });

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.rpcs[0]?.args).toEqual({ p_kind: 'category', p_id: OTHER, p_blocked: true, p_reason: REASON });
    expect(revalidate).toHaveBeenCalledWith('client-de-service', ID);
    expect(audited()).toEqual([['admin.content_block', 'success']]);
  });

  it('exige un motif, même pour rétablir', async () => {
    const result = await setContentBlockAction({ kind: 'menu', id: OTHER, blocked: false, reason: '' });

    expect(code(result)).toBe('VALIDATION');
    expect(db.rpcs).toEqual([]);
  });
});

describe('filtres de la liste', () => {
  it('ignore toute valeur invalide', () => {
    expect(
      parseRestaurantFilters({ status: 'tout', country: 'sn', unit: ID, from: '31/12/2026', page: '-2' }),
    ).toEqual({
      q: undefined,
      status: undefined,
      country: undefined,
      unit: undefined,
      from: undefined,
      to: undefined,
      page: 1,
    });
  });

  it('une unité n’est retenue qu’avec son pays ; le texte tapé est assaini', () => {
    const filters = parseRestaurantFilters({ country: ID, unit: OTHER, status: 'active' }, 'Chez (Awa)*,');

    expect(filters.unit).toBe(OTHER);
    expect(filters.status).toBe('active');
    expect(filters.q).not.toMatch(/[(),*]/);
  });

  it('filtre par pays, par niveau de l’unité, par statut et par date d’inscription (jour compris)', async () => {
    db.answer('administrative_regions.select', {
      data: { country_admin_levels: { hierarchy_level: 'commune' } },
    });

    const { query } = await restaurantQuery(
      db.client as never,
      { country: ID, unit: OTHER, status: 'active', from: '2026-01-01', to: '2026-01-31', page: 1 },
      'id',
      { count: false },
    );
    await query;

    expect(db.to('restaurants', 'select')[0]?.filters).toEqual([
      ['eq', 'status', 'active'],
      ['eq', 'country_id', ID],
      ['eq', 'commune_id', OTHER],
      ['gte', 'created_at', '2026-01-01T00:00:00.000Z'],
      ['lt', 'created_at', '2026-02-01T00:00:00.000Z'],
    ]);
  });

  it('une unité inconnue ne montre rien, jamais la liste entière', async () => {
    db.answer('administrative_regions.select', { data: null });

    const { query } = await restaurantQuery(db.client as never, { country: ID, unit: OTHER, page: 1 }, 'id', {
      count: false,
    });
    await query;

    expect(db.to('restaurants', 'select')[0]?.filters).toContainEqual(['is', 'id', null]);
  });

  it('la liste est lue par pages de 20 ; au-delà de la dernière, retour à la première', async () => {
    db.answer('restaurants.select', { data: null, error: { code: 'PGRST103' } }, { data: [], count: 3 });

    const result = await listRestaurants(db.client as never, { page: 4 });

    expect(db.to('restaurants', 'select').map((call) => call.range)).toEqual([
      [60, 79],
      [0, 19],
    ]);
    expect(result).toMatchObject({ page: 1, pageCount: 1, total: 3 });
  });
});

describe('export CSV des restaurants', () => {
  const row = (name: string) => ({
    slug: 'chez-awa',
    name,
    status: 'active',
    is_publicly_visible: true,
    created_at: '2026-11-02T10:00:00Z',
    countries: { iso2: 'SN', names: { fr: 'Sénégal' } },
  });
  const input = { locale: 'fr', query: { status: 'active' } };

  it('colonnes limitées, formule neutralisée, trace écrite avant le fichier', async () => {
    db.answer('restaurants.select', { data: [row('=HYPERLINK("http://exemple.test")')] });

    const result = await exportRestaurantsAction(input);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const columns = db.to('restaurants', 'select')[0]?.columns ?? '';
    for (const forbidden of ['phone', 'latitude', 'longitude', 'owner', '*']) expect(columns).not.toContain(forbidden);
    expect(db.rpcs).toEqual([
      {
        name: 'admin_log_export',
        args: {
          p_list: 'restaurants',
          p_rows: 1,
          p_filters: { status: 'active', country: null, unit: null, from: null, to: null, searched: false },
        },
      },
    ]);
    expect(result.data.filename).toMatch(/^voiresto-restaurants-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(result.data.content).toContain(`"'=HYPERLINK(""http://exemple.test"")"`);
    expect(result.data.content).toContain('Sénégal;2026-11-02');
    expect(result.data).toMatchObject({ rows: 1, capped: false });
    expect(audited()).toEqual([['admin.export', 'success']]);
  });

  it('le texte tapé filtre l’export mais n’entre jamais au journal', async () => {
    recallSearch.mockResolvedValue('Awa');
    db.answer('restaurants.select', { data: [row('Chez Awa')] });

    await exportRestaurantsAction({ locale: 'fr', query: { s: '1' } });

    expect(db.to('restaurants', 'select')[0]?.filters).toContainEqual(['or', 'name.ilike.*Awa*,slug.ilike.*Awa*']);
    expect(JSON.stringify(db.rpcs[0]?.args)).not.toContain('Awa');
    expect(db.rpcs[0]?.args?.p_filters).toMatchObject({ searched: true });
  });

  it('plafonne à 5 000 lignes et le dit', async () => {
    const chunk = { data: Array.from({ length: 1000 }, () => row('Chez Awa')) };
    db.answer('restaurants.select', chunk, chunk, chunk, chunk, chunk, { data: [row('de trop')] });

    const result = await exportRestaurantsAction(input);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({ rows: 5000, capped: true });
    expect(result.data.content).not.toContain('de trop');
    expect(db.rpcs[0]?.args?.p_rows).toBe(5000);
    expect(db.to('restaurants', 'select').at(-1)?.range).toEqual([5000, 5000]);
  });

  it('sans trace écrite (refus de la base), aucun fichier n’est rendu', async () => {
    db.answer('restaurants.select', { data: [row('Chez Awa')] });
    db.answer('rpc.admin_log_export', { error: { code: '42501' } });

    const result = await exportRestaurantsAction(input);

    expect(code(result)).toBe('FORBIDDEN');
    expect(audited()).toEqual([['admin.export', 'denied']]);
  });
});
