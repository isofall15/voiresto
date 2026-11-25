import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError, UnauthenticatedError } from '@/lib/security/errors';
import { MemoryRateLimiter, RATE_LIMIT_RULES, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';
const REFERENCE = 'PAY-0123456789ABCDEF0123';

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

const supabase = { from: vi.fn() };
const requireUser = vi.fn();
const assertRestaurantOwnership = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser,
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership,
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const startSubscriptionPayment = vi.fn();
vi.mock('../services/start-payment', () => ({ startSubscriptionPayment }));

const { startPaymentAction } = await import('../actions/start-payment');
const { startPaymentSchema } = await import('../schemas/subscription');

const input = { restaurantId: RESTAURANT_ID, method: 'wave', locale: 'fr' };

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  requireUser.mockReset().mockResolvedValue({ userId: USER_ID, roles: ['restaurateur'], supabase });
  assertRestaurantOwnership.mockReset().mockResolvedValue(undefined);
  auditLog.mockReset().mockResolvedValue(true);
  startSubscriptionPayment.mockReset().mockResolvedValue({
    outcome: 'redirect',
    redirectUrl: 'https://pay.example.test/x',
    reference: REFERENCE,
    paymentId: PAYMENT_ID,
  });
});

describe('startPaymentAction', () => {
  it('démarre le paiement pour le propriétaire du restaurant, avec SON client (RLS) et l’identifiant de requête', async () => {
    const result = await startPaymentAction(input);

    expect(result).toMatchObject({ ok: true, data: { outcome: 'redirect', reference: REFERENCE } });
    expect(assertRestaurantOwnership).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
      RESTAURANT_ID,
    );
    expect(startSubscriptionPayment).toHaveBeenCalledWith({
      supabase,
      restaurantId: RESTAURANT_ID,
      method: 'wave',
      locale: 'fr',
      requestId: 'req_essai',
      // Le restaurateur connecté : sert à lire SON nom et SON e-mail si le prestataire les exige (phase 18, adaptateur SasPay).
      userId: USER_ID,
    });
  });

  it('consigne la tentative dans l’audit, avec le paiement créé', async () => {
    await startPaymentAction(input);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payment.start',
        resourceType: 'payment',
        resourceId: PAYMENT_ID,
        outcome: 'success',
      }),
    );
  });

  it('une tentative sans paiement créé est auditée sans identifiant de ressource', async () => {
    startSubscriptionPayment.mockResolvedValue({ outcome: 'unavailable', reason: 'no_provider' });
    const result = await startPaymentAction(input);
    expect(result).toMatchObject({
      ok: true,
      data: { outcome: 'unavailable', reason: 'no_provider' },
    });
    expect(auditLog.mock.calls[0]?.[0]).not.toHaveProperty('resourceId', expect.any(String));
  });

  it.each([
    ['amountMinor', 1],
    ['amount', 1],
    ['currency', 'EUR'],
    ['currencyCode', 'EUR'],
    ['price', 0],
    ['period', 12],
    ['status', 'succeeded'],
    ['providerCode', 'mock'],
  ])(
    'le navigateur ne peut pas imposer « %s » : champ refusé, rien n’est démarré',
    async (name, value) => {
      const result = await startPaymentAction({ ...input, [name]: value });
      expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
      expect(startSubscriptionPayment).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['moyen inconnu', { method: 'bitcoin' }],
    ['langue inconnue', { locale: 'de' }],
    ['identifiant invalide', { restaurantId: 'pas-un-uuid' }],
    ['moyen absent', { method: undefined }],
  ])('refuse : %s', async (_label, override) => {
    const result = await startPaymentAction({ ...input, ...override });
    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(startSubscriptionPayment).not.toHaveBeenCalled();
  });

  it('refuse un visiteur non connecté', async () => {
    requireUser.mockRejectedValue(new UnauthenticatedError('Aucune session'));
    const result = await startPaymentAction(input);
    expect(result).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(startSubscriptionPayment).not.toHaveBeenCalled();
  });

  it('le restaurant d’un autre restaurateur est « introuvable » : rien n’est démarré', async () => {
    assertRestaurantOwnership.mockRejectedValue(new NotFoundError('Restaurant introuvable'));
    const result = await startPaymentAction(input);
    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(startSubscriptionPayment).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'payment.start', outcome: 'denied' }),
    );
  });

  it('limite le nombre de tentatives : la onzième en dix minutes est refusée', async () => {
    expect(RATE_LIMIT_RULES.paymentStart.limit).toBe(10);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(await startPaymentAction(input)).toMatchObject({ ok: true });
    }
    expect(await startPaymentAction(input)).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
    expect(startSubscriptionPayment).toHaveBeenCalledTimes(10);
  });

  it('une erreur du service est convertie en erreur générique, sans détail', async () => {
    startSubscriptionPayment.mockRejectedValue(new Error('détail interne : clé secrète abc'));
    const result = await startPaymentAction(input);
    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain('clé secrète');
  });
});

describe('startPaymentSchema', () => {
  it('ne porte que le restaurant, le moyen et la langue', () => {
    expect(Object.keys(startPaymentSchema.shape).sort()).toEqual([
      'locale',
      'method',
      'restaurantId',
    ]);
  });

  it('accepte les cinq moyens de paiement', () => {
    for (const method of ['wave', 'orange_money', 'mtn_momo', 'other_mobile_money', 'card']) {
      expect(startPaymentSchema.safeParse({ ...input, method }).success, method).toBe(true);
    }
  });
});
