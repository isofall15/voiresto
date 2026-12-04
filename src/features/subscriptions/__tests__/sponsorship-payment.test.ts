import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRegistry, type PaymentRegistry } from '@/lib/payments/registry';
import { selectPricePlan, type PricePlan } from '@/lib/payments/pricing';

// Paiement d'une mise en avant et cartes de la page « Abonnements » (prompt 22).
vi.mock('server-only', () => ({}));
vi.mock('@/lib/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3100/',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai',
  },
}));

const SECRET = 'essai-secret-prestataire-simule-0123456789';
const holder: { registry: PaymentRegistry } = { registry: createRegistry({ enabled: [] }) };
vi.mock('@/lib/payments/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/payments/registry')>()),
  getRegistry: async () => holder.registry,
}));

const records = vi.hoisted(() => ({
  beginSubscriptionPayment: vi.fn(),
  beginSponsorshipPayment: vi.fn(),
  attachProviderReference: vi.fn(),
  markAttemptFailed: vi.fn(),
}));
vi.mock('../services/payment-records', () => records);
vi.mock('@/lib/security/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const requireUserOrRedirect = vi.fn();
vi.mock('@/lib/security/page-guard', () => ({ requireUserOrRedirect }));

let tables: Record<string, unknown>;
function builder(table: string) {
  const settle = async () => ({ data: tables[table] ?? null, error: null });
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    gt: () => chain,
    order: () => chain,
    maybeSingle: settle,
    then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => settle().then(resolve, reject),
  };
  return chain;
}
const supabase = { from: (table: string) => builder(table) } as never;

const { startSubscriptionPayment } = await import('../services/start-payment');
const { listSubscriptionCards } = await import('../queries/list-subscriptions');

const NOW = new Date('2026-12-04T10:00:00.000Z');
const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const plan = (code: string, amount: number) => ({
  id: code === 'restaurant_base' ? '55555555-5555-4555-8555-555555555555' : '77777777-7777-4777-8777-777777777777',
  plan_code: code,
  currency_code: 'XOF',
  amount_minor: amount,
  period_months: 1,
  effective_from: '2026-11-19T00:00:00.000Z',
  effective_to: null,
  is_active: true,
});

beforeEach(() => {
  holder.registry = createRegistry({ enabled: ['mock'], mockSecret: SECRET });
  Object.values(records).forEach((mock) => mock.mockReset());
  records.attachProviderReference.mockResolvedValue(true);
  records.beginSponsorshipPayment.mockResolvedValue({
    ok: true,
    payment_id: '66666666-6666-4666-8666-666666666666',
    internal_reference: 'PAY-0123456789ABCDEF0123',
    amount_minor: 5000,
    currency_code: 'XOF',
    covers_from: '2026-12-04T10:00:00.000Z',
    covers_to: '2027-01-04T10:00:00.000Z',
  });
  tables = {
    restaurants: { id: RESTAURANT_ID, country_id: 'c', countries: { iso2: 'SN', currency_code: 'XOF' } },
    country_payment_methods: { method: 'wave' },
    pricing_plans: [plan('restaurant_base', 3000), plan('restaurant_sponsorship', 5000)],
  };
});

const args = {
  supabase,
  restaurantId: RESTAURANT_ID,
  method: 'wave' as const,
  locale: 'fr' as const,
  requestId: 'req_essai',
  now: NOW,
  purpose: 'sponsorship' as const,
};

describe('démarrage d’un paiement de mise en avant', () => {
  it('prend le tarif de la mise en avant et la fonction de la base qui lui correspond', async () => {
    const result = await startSubscriptionPayment(args);

    expect(result.outcome).toBe('redirect');
    expect(records.beginSponsorshipPayment).toHaveBeenCalledWith(
      expect.objectContaining({ pricingPlanId: '77777777-7777-4777-8777-777777777777' }),
    );
    expect(records.beginSubscriptionPayment).not.toHaveBeenCalled();
  });

  it('sans tarif de mise en avant, aucune tentative même si l’abonnement a un prix', async () => {
    tables.pricing_plans = [plan('restaurant_base', 3000)];

    expect(await startSubscriptionPayment(args)).toEqual({ outcome: 'unavailable', reason: 'no_price' });
    expect(records.beginSponsorshipPayment).not.toHaveBeenCalled();
  });

  it('un restaurant que la base juge non éligible est refusé clairement', async () => {
    records.beginSponsorshipPayment.mockResolvedValue({ ok: false, code: 'restaurant_not_eligible' });

    expect(await startSubscriptionPayment(args)).toEqual({ outcome: 'unavailable', reason: 'not_eligible' });
  });

  it('le choix du prix ne confond pas les deux produits', () => {
    const plans: PricePlan[] = [plan('restaurant_base', 3000), plan('restaurant_sponsorship', 5000)].map((value) => ({
      id: value.id,
      planCode: value.plan_code,
      currencyCode: value.currency_code,
      amountMinor: value.amount_minor,
      periodMonths: 1,
      effectiveFrom: value.effective_from,
      effectiveTo: null,
      isActive: true,
    }));
    const options = { currencyCode: 'XOF', now: NOW };
    expect(selectPricePlan(plans, options)?.amountMinor).toBe(3000);
    expect(selectPricePlan(plans, { ...options, planCode: 'restaurant_sponsorship' })?.amountMinor).toBe(5000);
  });
});

const restaurant = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  name: `Resto ${id}`,
  status: 'active',
  country_id: 'c',
  deactivated_by_admin_at: null,
  countries: { iso2: 'SN', currency_code: 'XOF', currencies: { decimals: 0 } },
  subscriptions: { status: 'active', expires_at: '2027-01-15T00:00:00.000Z' },
  ...patch,
});

describe('cartes : qui peut se mettre en avant', () => {
  beforeEach(() => {
    requireUserOrRedirect.mockResolvedValue({ userId: 'u', supabase });
    tables = {
      restaurants: [
        restaurant('a'),
        restaurant('b', { status: 'pending_payment', subscriptions: { status: 'pending', expires_at: null } }),
        restaurant('c', { deactivated_by_admin_at: '2026-12-01T00:00:00.000Z' }),
        restaurant('d', { subscriptions: { status: 'active', expires_at: '2026-12-01T00:00:00.000Z' } }),
      ],
      country_payment_methods: [{ country_id: 'c', method: 'wave' }],
      pricing_plans: [plan('restaurant_base', 3000), plan('restaurant_sponsorship', 5000)],
      payments: [{ restaurant_id: 'a', internal_reference: 'PAY-AAAAAAAAAAAAAAAAAAAA', purpose: 'sponsorship' }],
      sponsored_restaurants: [
        { restaurant_id: 'a', ends_at: '2026-12-20T00:00:00.000Z' },
        { restaurant_id: 'a', ends_at: '2027-01-20T00:00:00.000Z' },
      ],
    };
  });

  it('seul un restaurant visible du public reçoit l’offre, avec sa dernière échéance', async () => {
    const { cards } = await listSubscriptionCards('fr', NOW);

    expect(cards.map((value) => Boolean(value.sponsorship))).toEqual([true, false, false, false]);
    expect(cards[0]?.sponsorship).toEqual({
      activeUntil: '2027-01-20T00:00:00.000Z',
      price: { amountMinor: 5000, currencyCode: 'XOF', decimals: 0 },
      pendingReference: 'PAY-AAAAAAAAAAAAAAAAAAAA',
    });
    // La tentative de mise en avant ne bloque pas le paiement de l'abonnement.
    expect(cards[0]?.pendingReference).toBeNull();
    expect(cards[0]?.price?.amountMinor).toBe(3000);
  });
});
