import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '@/lib/security/errors';
import { createRegistry, type PaymentRegistry } from '@/lib/payments/registry';
import { MockProvider } from '@/lib/payments/providers/mock';

vi.mock('server-only', () => ({}));

const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const COUNTRY_ID = '11111111-1111-4111-8111-111111111111';
const PLAN_ID = '55555555-5555-4555-8555-555555555555';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';
const REFERENCE = 'PAY-0123456789ABCDEF0123';
const SECRET = 'essai-secret-prestataire-simule-0123456789';

vi.mock('@/lib/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3100/',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai',
  },
}));

const holder: { registry: PaymentRegistry } = { registry: createRegistry({ enabled: [] }) };
vi.mock('@/lib/payments/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/payments/registry')>()),
  getRegistry: async () => holder.registry,
}));

const beginSubscriptionPayment = vi.fn();
const attachProviderReference = vi.fn();
const markAttemptFailed = vi.fn();
vi.mock('../services/payment-records', () => ({
  beginSubscriptionPayment,
  attachProviderReference,
  markAttemptFailed,
}));

const logged: Array<{ event: string; fields: unknown }> = [];
vi.mock('@/lib/security/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: (event: string, fields: unknown) => logged.push({ event, fields }),
    error: (event: string, fields: unknown) => logged.push({ event, fields }),
  },
}));

type Outcome = { data: unknown; error: { code: string } | null };
let outcomes: Record<string, Outcome>;
const queried: Array<{ table: string; filters: Array<[string, unknown]> }> = [];

function builder(table: string) {
  const call = { table, filters: [] as Array<[string, unknown]> };
  queried.push(call);
  const settle = async () => outcomes[table] ?? { data: null, error: null };
  const chain: Record<string, unknown> = {
    select: () => chain,
    eq: (column: string, value: unknown) => {
      call.filters.push([column, value]);
      return chain;
    },
    maybeSingle: settle,
    then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) =>
      Promise.resolve(settle()).then(resolve, reject),
  };
  return chain;
}
const supabase = { from: (table: string) => builder(table) } as never;

const { startSubscriptionPayment } = await import('../services/start-payment');

const NOW = new Date('2026-11-24T10:00:00.000Z');
const planRow = {
  id: PLAN_ID,
  plan_code: 'restaurant_base',
  currency_code: 'XOF',
  amount_minor: 3000,
  period_months: 1,
  effective_from: '2026-11-19T00:00:00.000Z',
  effective_to: null,
  is_active: true,
};
const begun = {
  ok: true,
  payment_id: PAYMENT_ID,
  internal_reference: REFERENCE,
  amount_minor: 3000,
  currency_code: 'XOF',
  covers_from: '2026-11-24T10:00:00.000Z',
  covers_to: '2026-12-24T10:00:00.000Z',
};

const args = {
  supabase,
  restaurantId: RESTAURANT_ID,
  method: 'wave' as const,
  locale: 'fr' as const,
  requestId: 'req_essai',
  now: NOW,
};

beforeEach(() => {
  logged.length = 0;
  queried.length = 0;
  holder.registry = createRegistry({ enabled: ['mock'], mockSecret: SECRET });
  outcomes = {
    restaurants: {
      data: {
        id: RESTAURANT_ID,
        country_id: COUNTRY_ID,
        countries: { iso2: 'SN', currency_code: 'XOF' },
      },
      error: null,
    },
    country_payment_methods: { data: { method: 'wave' }, error: null },
    pricing_plans: { data: [planRow], error: null },
  };
  beginSubscriptionPayment.mockReset().mockResolvedValue(begun);
  attachProviderReference.mockReset().mockResolvedValue(true);
  markAttemptFailed.mockReset().mockResolvedValue(undefined);
  vi.restoreAllMocks();
});

describe('startSubscriptionPayment', () => {
  it('démarre un paiement : prix choisi par le serveur, adresse de retour dans la langue de la page', async () => {
    const createPayment = vi.spyOn(MockProvider.prototype, 'createPayment');

    const result = await startSubscriptionPayment(args);

    expect(result).toEqual({
      outcome: 'redirect',
      // Le prestataire simulé ramène le payeur par un chemin du site (quel que soit le port du serveur).
      redirectUrl: `/fr/dashboard/subscriptions/return?ref=${REFERENCE}`,
      reference: REFERENCE,
      paymentId: PAYMENT_ID,
    });
    // La version de prix est CHOISIE par le serveur (pricing_plans) ; AUCUN montant n'est transmis à la base.
    expect(beginSubscriptionPayment).toHaveBeenCalledWith({
      restaurantId: RESTAURANT_ID,
      providerCode: 'mock',
      method: 'wave',
      pricingPlanId: PLAN_ID,
      requestId: 'req_essai',
    });
    expect(Object.keys(beginSubscriptionPayment.mock.calls[0]![0] as object)).not.toContain(
      'amountMinor',
    );
    // Le montant donné au prestataire est celui de la BASE (réponse de begin_subscription_payment).
    expect(createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        internalReference: REFERENCE,
        amountMinor: 3000,
        currencyCode: 'XOF',
        countryIso2: 'SN',
      }),
    );
    expect(attachProviderReference).toHaveBeenCalledWith(
      PAYMENT_ID,
      expect.stringMatching(/^mock_/),
    );
  });

  it('lit le restaurant avec le client du restaurateur, filtré sur le restaurant demandé', async () => {
    await startSubscriptionPayment(args);
    expect(queried[0]).toEqual({ table: 'restaurants', filters: [['id', RESTAURANT_ID]] });
  });

  it('refuse sans prestataire activé : aucune tentative n’est créée', async () => {
    holder.registry = createRegistry({ enabled: [] });
    const result = await startSubscriptionPayment(args);
    expect(result).toEqual({ outcome: 'unavailable', reason: 'no_provider' });
    expect(beginSubscriptionPayment).not.toHaveBeenCalled();
  });

  it('refuse un moyen non activé dans le pays', async () => {
    outcomes.country_payment_methods = { data: null, error: null };
    const result = await startSubscriptionPayment(args);
    expect(result).toEqual({ outcome: 'unavailable', reason: 'method_unavailable' });
    expect(beginSubscriptionPayment).not.toHaveBeenCalled();
  });

  it('refuse quand la devise du pays n’a aucun prix en vigueur', async () => {
    outcomes.pricing_plans = { data: [{ ...planRow, is_active: false }], error: null };
    expect(await startSubscriptionPayment(args)).toEqual({
      outcome: 'unavailable',
      reason: 'no_price',
    });
    outcomes.pricing_plans = { data: [{ ...planRow, currency_code: 'GHS' }], error: null };
    expect(await startSubscriptionPayment(args)).toEqual({
      outcome: 'unavailable',
      reason: 'no_price',
    });
    expect(beginSubscriptionPayment).not.toHaveBeenCalled();
  });

  it('signale une tentative déjà en cours avec sa référence', async () => {
    beginSubscriptionPayment.mockResolvedValue({
      ok: false,
      code: 'payment_in_progress',
      internal_reference: REFERENCE,
    });
    expect(await startSubscriptionPayment(args)).toEqual({
      outcome: 'in_progress',
      reference: REFERENCE,
    });
  });

  it.each([
    ['restaurant_not_payable', 'not_payable'],
    ['subscription_not_payable', 'not_payable'],
    ['not_found', 'not_payable'],
    ['price_changed', 'price_changed'],
  ])(
    'la base répond « %s » : résultat « %s », rien n’est envoyé au prestataire',
    async (code, reason) => {
      beginSubscriptionPayment.mockResolvedValue({ ok: false, code });
      const createPayment = vi.spyOn(MockProvider.prototype, 'createPayment');
      expect(await startSubscriptionPayment(args)).toEqual({ outcome: 'unavailable', reason });
      expect(createPayment).not.toHaveBeenCalled();
    },
  );

  it('une tentative en cours sans référence lisible est traitée comme non payable', async () => {
    beginSubscriptionPayment.mockResolvedValue({ ok: false, code: 'payment_in_progress' });
    expect(await startSubscriptionPayment(args)).toEqual({
      outcome: 'unavailable',
      reason: 'not_payable',
    });
  });

  it('une panne du prestataire marque la tentative « failed » sans rien révéler', async () => {
    vi.spyOn(MockProvider.prototype, 'createPayment').mockRejectedValue(
      new Error('detail secret : numéro 771234567'),
    );

    const result = await startSubscriptionPayment(args);

    expect(result).toEqual({ outcome: 'unavailable', reason: 'provider_error' });
    expect(markAttemptFailed).toHaveBeenCalledWith(PAYMENT_ID, 'provider_error');
    expect(attachProviderReference).not.toHaveBeenCalled();
    expect(JSON.stringify(logged)).not.toContain('771234567');
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,x',
    'http://evil.example/pay',
    'https://user:pass@pay.example/x',
    'pas une adresse',
  ])('refuse l’adresse de redirection « %s » du prestataire', async (redirectUrl) => {
    vi.spyOn(MockProvider.prototype, 'createPayment').mockResolvedValue({
      providerReference: 'mock_x',
      redirectUrl,
    });
    const result = await startSubscriptionPayment(args);
    expect(result).toEqual({ outcome: 'unavailable', reason: 'provider_error' });
    expect(markAttemptFailed).toHaveBeenCalledWith(PAYMENT_ID, 'provider_error');
  });

  it('accepte une adresse https du prestataire', async () => {
    vi.spyOn(MockProvider.prototype, 'createPayment').mockResolvedValue({
      providerReference: 'mock_x',
      redirectUrl: 'https://pay.example.test/checkout/abc',
    });
    expect(await startSubscriptionPayment(args)).toMatchObject({
      outcome: 'redirect',
      redirectUrl: 'https://pay.example.test/checkout/abc',
    });
  });

  it('continue (et le signale) si la référence du prestataire n’a pas pu être mémorisée', async () => {
    attachProviderReference.mockResolvedValue(false);
    expect(await startSubscriptionPayment(args)).toMatchObject({ outcome: 'redirect' });
    expect(logged.some((entry) => entry.event === 'payment_reference_not_attached')).toBe(true);
  });

  it('construit l’adresse de retour dans la langue demandée', async () => {
    const createPayment = vi.spyOn(MockProvider.prototype, 'createPayment');
    await startSubscriptionPayment({ ...args, locale: 'ar' });
    expect(createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        returnUrl: `http://localhost:3100/ar/dashboard/subscriptions/return?ref=${REFERENCE}`,
      }),
    );
  });

  it('un restaurant introuvable (autre propriétaire : la RLS ne le renvoie pas) lève « introuvable »', async () => {
    outcomes.restaurants = { data: null, error: null };
    await expect(startSubscriptionPayment(args)).rejects.toBeInstanceOf(NotFoundError);
    expect(beginSubscriptionPayment).not.toHaveBeenCalled();
  });

  it('une erreur de lecture de la base est remontée sans le message de la base', async () => {
    outcomes.pricing_plans = { data: null, error: { code: '42501' } };
    await expect(startSubscriptionPayment(args)).rejects.toThrow('code 42501');
  });
});
