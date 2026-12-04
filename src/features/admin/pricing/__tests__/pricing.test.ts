import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from '../../__tests__/fake-db';

// Tarifs et moyens de paiement (prompt 22). Un nouveau prix est une NOUVELLE version créée par la base : l'application
// ne modifie jamais un prix existant (la non-rétroactivité sur les abonnements est prouvée par pgTAP 36).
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

const { parseAmount } = await import('../services/amount');
const { createPriceAction } = await import('../actions/create-price');
const { setPaymentMethodAction } = await import('../actions/set-payment-method');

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
describe('montant saisi', () => {
  it.each([
    ['3000', 0, 3000],
    ['3 000', 0, 3000],
    ['59,50', 2, 5950],
    ['59.5', 2, 5950],
  ])('« %s » avec %i décimales vaut %i', (value, decimals, expected) => {
    expect(parseAmount(value, decimals)).toBe(expected);
  });

  it.each(['0', '-5', '3000,5', 'abc', '', '1e6'])('« %s » est refusé pour le franc CFA', (value) => {
    expect(parseAmount(value, 0)).toBeNull();
  });
});

const price = { planCode: 'restaurant_sponsorship' as const, currencyCode: 'XOF', amount: '5 000' };

describe('nouveau prix', () => {
  it('passe par la fonction de la base, en unité minimale, sans toucher aux prix existants', async () => {
    db.answer('currencies.select', { data: { decimals: 0 } });
    db.answer('rpc.admin_create_price_version', { data: { ok: true } });

    const result = await createPriceAction(price);

    expect(result).toEqual({ ok: true, data: { outcome: 'done' } });
    expect(db.rpcs).toEqual([
      {
        name: 'admin_create_price_version',
        args: { p_plan_code: 'restaurant_sponsorship', p_currency_code: 'XOF', p_amount_minor: 5000 },
      },
    ]);
    expect(db.calls.filter((call) => call.table === 'pricing_plans')).toEqual([]);
    expect(db.calls.filter((call) => call.table === 'subscriptions')).toEqual([]);
  });

  it('devise inconnue ou montant impossible : rien n’est écrit', async () => {
    db.answer('currencies.select', { data: null });
    expect(await createPriceAction(price)).toEqual({ ok: true, data: { outcome: 'unknown_currency' } });

    db.answer('currencies.select', { data: { decimals: 0 } });
    expect(await createPriceAction({ ...price, amount: '12,5' })).toEqual({
      ok: true,
      data: { outcome: 'invalid_amount' },
    });
    expect(db.rpcs).toEqual([]);
  });

  it('un produit inconnu est refusé avant toute lecture', async () => {
    const result = await createPriceAction({ ...price, planCode: 'restaurant_vip' as 'restaurant_base' });
    expect(result.ok ? 'OK' : result.error.code).toBe('VALIDATION');
    expect(db.calls).toEqual([]);
  });
});

describe('moyens de paiement par pays', () => {
  it('retirer désactive la ligne sans la supprimer', async () => {
    db.answer('country_payment_methods.update', { data: [{ method: 'wave' }] });

    await setPaymentMethodAction({ countryId: ID, method: 'wave', active: false });

    expect(db.to('country_payment_methods', 'update')[0]?.payload).toEqual({ is_active: false });
    expect(db.to('country_payment_methods', 'insert')).toEqual([]);
    expect(db.to('country_payment_methods', 'delete')).toEqual([]);
  });

  it('proposer un moyen jamais proposé le crée', async () => {
    db.answer('country_payment_methods.update', { data: [] });

    await setPaymentMethodAction({ countryId: ID, method: 'orange_money', active: true });

    expect(db.to('country_payment_methods', 'insert')[0]?.payload).toEqual({
      country_id: ID,
      method: 'orange_money',
      is_active: true,
    });
    expect(auditLog.mock.calls.at(-1)?.[0]).toMatchObject({
      action: 'admin.payment_method_change',
      resourceId: ID,
    });
  });
});
