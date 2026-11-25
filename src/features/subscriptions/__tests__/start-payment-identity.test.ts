import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRegistry, type PaymentRegistry } from '@/lib/payments/registry';
import { MockProvider } from '@/lib/payments/providers/mock';
import { SaaSPayProvider } from '@/lib/payments/providers/saaspay';

vi.mock('server-only', () => ({}));

/**
 * Démarrage d'un paiement avec un prestataire qui exige l'identité du payeur (SasPay) : le nom et l'e-mail du restaurateur sont
 * lus dans SON profil, avant de créer la tentative, transmis au prestataire, et n'apparaissent nulle part ailleurs (décision du
 * propriétaire du 24/11/2026).
 */

const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const COUNTRY_ID = '11111111-1111-4111-8111-111111111111';
const PLAN_ID = '55555555-5555-4555-8555-555555555555';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';
const USER_ID = '99999999-9999-4999-8999-999999999999';
const REFERENCE = 'PAY-0123456789ABCDEF0123';
const API_KEY = ['sk_test_', 'essai', '0'.repeat(30)].join('');
const WEBHOOK_SECRET = 'essai-secret-webhook-saaspay-0123456789abcdef';
const NAME = 'Awa Diop';
const EMAIL = 'awa.diop@example.test';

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
    info: (event: string, fields: unknown) => logged.push({ event, fields }),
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
  userId: USER_ID,
  now: NOW,
};

beforeEach(() => {
  vi.restoreAllMocks();
  logged.length = 0;
  queried.length = 0;
  holder.registry = createRegistry({
    enabled: ['saaspay'],
    saaspay: { apiKey: API_KEY, webhookSecret: WEBHOOK_SECRET, environment: 'sandbox' },
  });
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
    pricing_plans: {
      data: [
        {
          id: PLAN_ID,
          plan_code: 'restaurant_base',
          currency_code: 'XOF',
          amount_minor: 3000,
          period_months: 1,
          effective_from: '2026-11-19T00:00:00.000Z',
          effective_to: null,
          is_active: true,
        },
      ],
      error: null,
    },
    profiles: { data: { full_name: NAME, email: EMAIL }, error: null },
  };
  beginSubscriptionPayment.mockReset().mockResolvedValue(begun);
  attachProviderReference.mockReset().mockResolvedValue(true);
  markAttemptFailed.mockReset().mockResolvedValue(undefined);
});

describe('paiement avec un prestataire qui exige l’identité (SasPay)', () => {
  it('lit le nom et l’e-mail du restaurateur dans SON profil, les transmet au prestataire, et envoie le payeur sur sa page', async () => {
    const createPayment = vi.spyOn(SaaSPayProvider.prototype, 'createPayment').mockResolvedValue({
      providerReference: 'session-essai',
      redirectUrl: 'https://sandbox-checkout.saspay.me/abc',
    });

    const result = await startSubscriptionPayment(args);

    expect(result).toEqual({
      outcome: 'redirect',
      redirectUrl: 'https://sandbox-checkout.saspay.me/abc',
      reference: REFERENCE,
      paymentId: PAYMENT_ID,
    });
    // Le profil est lu pour LE restaurateur connecté, et nul autre.
    const profileRead = queried.find((call) => call.table === 'profiles');
    expect(profileRead?.filters).toEqual([['id', USER_ID]]);
    expect(createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        internalReference: REFERENCE,
        amountMinor: 3000,
        currencyCode: 'XOF',
        customer: { name: NAME, email: EMAIL },
      }),
    );
    // L'identifiant de SESSION du prestataire est enregistré (rapprochement de secours, jamais lu du navigateur).
    expect(attachProviderReference).toHaveBeenCalledWith(PAYMENT_ID, 'session-essai');
  });

  it('lit l’identité AVANT de créer la tentative : sans profil, aucune tentative n’existe', async () => {
    outcomes.profiles = { data: null, error: null };
    await expect(startSubscriptionPayment(args)).rejects.toThrow(/profil/);
    expect(beginSubscriptionPayment).not.toHaveBeenCalled();

    outcomes.profiles = { data: null, error: { code: '42501' } };
    await expect(startSubscriptionPayment(args)).rejects.toThrow(/profil/);
    expect(beginSubscriptionPayment).not.toHaveBeenCalled();
  });

  it('refuse de continuer sans identifiant du restaurateur connecté, avant toute tentative', async () => {
    const withoutUser = { ...args, userId: undefined as unknown as string };
    await expect(startSubscriptionPayment(withoutUser)).rejects.toThrow(/Identité/);
    expect(beginSubscriptionPayment).not.toHaveBeenCalled();
    expect(queried.some((call) => call.table === 'profiles')).toBe(false);
  });

  it('une erreur du prestataire ne laisse ni le nom ni l’e-mail dans les journaux ni dans le résultat', async () => {
    vi.spyOn(SaaSPayProvider.prototype, 'createPayment').mockRejectedValue(
      new Error(`échec pour ${NAME} <${EMAIL}>`),
    );

    const result = await startSubscriptionPayment(args);

    expect(result).toEqual({ outcome: 'unavailable', reason: 'provider_error' });
    expect(markAttemptFailed).toHaveBeenCalledWith(PAYMENT_ID, 'provider_error');
    const everything = JSON.stringify([logged, result, beginSubscriptionPayment.mock.calls]);
    for (const personal of [NAME, 'Awa', EMAIL, 'awa.diop'])
      expect(everything).not.toContain(personal);
  });

  it('la tentative créée en base ne reçoit ni le nom, ni l’e-mail, ni un montant', async () => {
    vi.spyOn(SaaSPayProvider.prototype, 'createPayment').mockResolvedValue({
      providerReference: 'session-essai',
      redirectUrl: 'https://sandbox-checkout.saspay.me/abc',
    });
    await startSubscriptionPayment(args);
    const given = JSON.stringify(beginSubscriptionPayment.mock.calls[0]![0]);
    for (const personal of [NAME, EMAIL]) expect(given).not.toContain(personal);
    expect(Object.keys(beginSubscriptionPayment.mock.calls[0]![0] as object)).not.toContain(
      'amountMinor',
    );
  });

  it('refuse d’envoyer le payeur ailleurs que sur une adresse https acceptée', async () => {
    vi.spyOn(SaaSPayProvider.prototype, 'createPayment').mockResolvedValue({
      providerReference: 'session-essai',
      redirectUrl: 'javascript:alert(1)',
    });
    expect(await startSubscriptionPayment(args)).toEqual({
      outcome: 'unavailable',
      reason: 'provider_error',
    });
    expect(markAttemptFailed).toHaveBeenCalledWith(PAYMENT_ID, 'provider_error');
  });

  it('un pays que SasPay ne couvre pas n’a aucun prestataire : rien n’est lu ni créé', async () => {
    outcomes.restaurants = {
      data: {
        id: RESTAURANT_ID,
        country_id: COUNTRY_ID,
        countries: { iso2: 'NE', currency_code: 'XOF' },
      },
      error: null,
    };
    expect(await startSubscriptionPayment(args)).toEqual({
      outcome: 'unavailable',
      reason: 'no_provider',
    });
    expect(beginSubscriptionPayment).not.toHaveBeenCalled();
    expect(queried.some((call) => call.table === 'profiles')).toBe(false);
  });
});

describe('paiement avec le prestataire simulé (aucune identité)', () => {
  it('ne lit pas le profil et ne transmet aucune identité', async () => {
    holder.registry = createRegistry({
      enabled: ['mock'],
      mockSecret: 'essai-secret-prestataire-simule-0123456789',
    });
    const createPayment = vi.spyOn(MockProvider.prototype, 'createPayment');

    await startSubscriptionPayment(args);

    expect(queried.some((call) => call.table === 'profiles')).toBe(false);
    expect(Object.keys(createPayment.mock.calls[0]![0] as object)).not.toContain('customer');
  });
});
