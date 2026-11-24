import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';
const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const PLAN_ID = '55555555-5555-4555-8555-555555555555';
const REFERENCE = 'PAY-0123456789ABCDEF0123';

const rpc = vi.fn();
const updates: Array<{ table: string; payload: unknown; filters: Array<[string, unknown]> }> = [];
let updateResult: { data: unknown; error: { code: string } | null };

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc,
    from: (table: string) => ({
      update: (payload: unknown) => {
        const call = { table, payload, filters: [] as Array<[string, unknown]> };
        updates.push(call);
        const chain: Record<string, unknown> = {
          eq: (column: string, value: unknown) => {
            call.filters.push([column, value]);
            return chain;
          },
          select: () => chain,
          then: (resolve: (value: unknown) => void) => resolve(updateResult),
        };
        return chain;
      },
    }),
  }),
}));

const logged: Array<{ event: string; fields: Record<string, unknown> }> = [];
vi.mock('@/lib/security/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: (event: string, fields: Record<string, unknown>) => logged.push({ event, fields }),
  },
}));

const { applyPaymentEvent, attachProviderReference, beginSubscriptionPayment, markAttemptFailed } =
  await import('../services/payment-records');

const event = {
  eventId: 'evt_1',
  type: 'payment.succeeded' as const,
  internalReference: REFERENCE,
  providerReference: 'mock_abc',
  amountMinor: 3000,
  currencyCode: 'XOF',
  failureCode: null,
  payload: { type: 'payment.succeeded', amount: 3000 },
};

beforeEach(() => {
  rpc.mockReset();
  updates.length = 0;
  logged.length = 0;
  updateResult = { data: [{ id: PAYMENT_ID }], error: null };
});

describe('beginSubscriptionPayment', () => {
  const args = {
    restaurantId: RESTAURANT_ID,
    providerCode: 'mock',
    method: 'wave' as const,
    pricingPlanId: PLAN_ID,
    requestId: 'req_essai',
  };

  it('appelle la fonction de la base sans AUCUN montant, avec la durée de validité d’une tentative', async () => {
    rpc.mockResolvedValue({
      data: {
        ok: true,
        payment_id: PAYMENT_ID,
        internal_reference: REFERENCE,
        amount_minor: 3000,
        currency_code: 'XOF',
        covers_from: '2026-11-24T10:00:00Z',
        covers_to: '2026-12-24T10:00:00Z',
      },
      error: null,
    });

    const result = await beginSubscriptionPayment(args);

    expect(result).toMatchObject({ ok: true, amount_minor: 3000 });
    expect(rpc).toHaveBeenCalledWith('begin_subscription_payment', {
      p_restaurant_id: RESTAURANT_ID,
      p_provider_code: 'mock',
      p_method: 'wave',
      p_pricing_plan_id: PLAN_ID,
      p_pending_ttl_minutes: 30,
      p_request_id: 'req_essai',
    });
    expect(Object.keys(rpc.mock.calls[0]![1] as object).join()).not.toMatch(/amount|currency/);
  });

  it('reconnaît un refus de la base', async () => {
    rpc.mockResolvedValue({
      data: { ok: false, code: 'payment_in_progress', internal_reference: REFERENCE },
      error: null,
    });
    expect(await beginSubscriptionPayment(args)).toEqual({
      ok: false,
      code: 'payment_in_progress',
      internal_reference: REFERENCE,
    });
  });

  it('une erreur de la base lève avec le code SQLSTATE seulement (jamais le message)', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '57P01', message: 'détail : numéro 771234567' },
    });
    await expect(beginSubscriptionPayment(args)).rejects.toThrow('code 57P01');
    expect(JSON.stringify(logged)).not.toContain('771234567');
  });

  it('une réponse inattendue de la base est refusée', async () => {
    for (const data of [null, {}, { ok: true }, { ok: false, code: 'inconnu' }, 'texte']) {
      rpc.mockResolvedValue({ data, error: null });
      await expect(beginSubscriptionPayment(args), JSON.stringify(data)).rejects.toThrow(
        'Réponse inattendue',
      );
    }
  });
});

describe('applyPaymentEvent', () => {
  it('transmet l’événement normalisé à la fonction de traitement, avec l’identifiant de requête', async () => {
    rpc.mockResolvedValue({
      data: { outcome: 'confirmed', restaurant_id: RESTAURANT_ID },
      error: null,
    });

    const outcome = await applyPaymentEvent({
      providerCode: 'mock',
      event,
      requestId: 'req_essai',
    });

    expect(outcome).toEqual({ outcome: 'confirmed', restaurant_id: RESTAURANT_ID });
    expect(rpc).toHaveBeenCalledWith('process_payment_webhook', {
      p_provider_code: 'mock',
      p_event_id: 'evt_1',
      p_event_type: 'payment.succeeded',
      p_internal_reference: REFERENCE,
      p_payload: { type: 'payment.succeeded', amount: 3000 },
      p_provider_reference: 'mock_abc',
      p_amount_minor: 3000,
      p_currency_code: 'XOF',
      p_request_id: 'req_essai',
    });
  });

  it('OMET les valeurs absentes (jamais de « null » envoyé là où la base attend un texte)', async () => {
    rpc.mockResolvedValue({ data: { outcome: 'failed' }, error: null });
    await applyPaymentEvent({
      providerCode: 'mock',
      event: {
        ...event,
        type: 'payment.failed',
        providerReference: null,
        amountMinor: null,
        currencyCode: null,
        failureCode: 'timeout',
      },
      requestId: 'req_essai',
    });
    const sent = rpc.mock.calls[0]![1] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('p_provider_reference');
    expect(sent).not.toHaveProperty('p_amount_minor');
    expect(sent).not.toHaveProperty('p_currency_code');
    expect(sent).toHaveProperty('p_failure_code', 'timeout');
    expect(Object.values(sent)).not.toContain(null);
  });

  it('une panne de la base lève (le prestataire réessaiera) et journalise le code SQLSTATE, sans le message', async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: '08006', message: 'connexion perdue : mock_abc' },
    });
    await expect(
      applyPaymentEvent({ providerCode: 'mock', event, requestId: 'req_essai' }),
    ).rejects.toThrow('code 08006');
    expect(logged[0]).toMatchObject({
      event: 'payment_webhook_apply_failed',
      fields: { sqlState: '08006', provider: 'mock' },
    });
    expect(JSON.stringify(logged)).not.toContain('mock_abc');
  });

  it('refuse une réponse hors schéma', async () => {
    rpc.mockResolvedValue({ data: { outcome: 'inventé' }, error: null });
    await expect(
      applyPaymentEvent({ providerCode: 'mock', event, requestId: 'req_essai' }),
    ).rejects.toThrow('Réponse inattendue');
  });
});

describe('attachProviderReference et markAttemptFailed', () => {
  it('mémorise la référence du prestataire seulement tant que le paiement est en attente', async () => {
    expect(await attachProviderReference(PAYMENT_ID, 'mock_abc')).toBe(true);
    expect(updates[0]).toEqual({
      table: 'payments',
      payload: { provider_reference: 'mock_abc' },
      filters: [
        ['id', PAYMENT_ID],
        ['status', 'pending'],
      ],
    });
  });

  it('rend faux si rien n’a été mis à jour ou si la base refuse', async () => {
    updateResult = { data: [], error: null };
    expect(await attachProviderReference(PAYMENT_ID, 'mock_abc')).toBe(false);
    updateResult = { data: null, error: { code: '23505' } };
    expect(await attachProviderReference(PAYMENT_ID, 'mock_abc')).toBe(false);
    expect(logged[0]?.fields).toMatchObject({ sqlState: '23505' });
  });

  it('marque une tentative « failed » avec son code, seulement si elle est en attente', async () => {
    await markAttemptFailed(PAYMENT_ID, 'provider_error');
    expect(updates[0]).toMatchObject({
      table: 'payments',
      payload: { status: 'failed', failure_code: 'provider_error' },
      filters: [
        ['id', PAYMENT_ID],
        ['status', 'pending'],
      ],
    });
  });

  it('une erreur lors du marquage est journalisée sans lever', async () => {
    updateResult = { data: null, error: { code: '42501' } };
    await expect(markAttemptFailed(PAYMENT_ID, 'provider_error')).resolves.toBeUndefined();
    expect(logged[0]).toMatchObject({
      event: 'payment_mark_failed_error',
      fields: { sqlState: '42501' },
    });
  });
});
