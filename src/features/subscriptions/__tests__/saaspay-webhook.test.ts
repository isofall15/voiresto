import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRegistry, type PaymentRegistry } from '@/lib/payments/registry';
import { hmacSha256Hex } from '@/lib/payments/signature';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

/**
 * Route du webhook avec SasPay activé : de bout en bout, de la signature à l'appel de la base (simulée ici). Les corps reprennent
 * la forme exacte des notifications reçues lors du paiement d'essai réel (docs/payments.md, section 1.2 bis), valeurs fictives.
 */

const API_KEY = ['sk_test_', 'essai', '0'.repeat(30)].join('');
const SECRET = 'essai-secret-webhook-saaspay-0123456789abcdef';
const REFERENCE = 'PAY-0123456789ABCDEF0123';
const TRANSACTION_ID = '52e6c80b-a7e0-4224-9e6e-725f74339b53';
const FAKE_PHONE = '221000000000';
const RESTAURANT_ID = '33333333-3333-4333-8333-333333333333';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  hashWithServerKey: (value: string) => `h:${value}`,
}));

const holder: { registry: PaymentRegistry } = { registry: createRegistry({ enabled: [] }) };
vi.mock('@/lib/payments/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/payments/registry')>()),
  getRegistry: async () => holder.registry,
}));

vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn() }));

const applyPaymentEvent = vi.fn();
vi.mock('../services/payment-records', () => ({ applyPaymentEvent }));

const revalidateRestaurantPagesById = vi.fn();
vi.mock('@/lib/cache/restaurant-pages', () => ({ revalidateRestaurantPagesById }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ admin: true }) }));

const logged: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
vi.mock('@/lib/security/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'info', event, fields }),
    warn: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'warn', event, fields }),
    error: (event: string, fields: Record<string, unknown>) =>
      logged.push({ level: 'error', event, fields }),
  },
}));

const { handlePaymentWebhook } = await import('../services/webhook-route');

function transaction(overrides: Record<string, unknown> = {}) {
  return {
    id: TRANSACTION_ID,
    fee: '158.00',
    type: 'PAIEMENT',
    amount: '3000.00',
    msisdn: FAKE_PHONE,
    status: 'SUCCESS',
    charged: '3158.00',
    country: 'SN',
    network: 'wave_sn',
    currency: 'XOF',
    metadata: { nearesto_reference: REFERENCE },
    reference: '9a9610c3804640aebbe9cf467afc0e27',
    net_amount: '3000.00',
    fee_charge_mode: 'ADD_ON',
    ...overrides,
  };
}

const success = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({ event: 'transaction.success', data: transaction(overrides) });

/** Requête signée comme SasPay : en-têtes `X-Webhook-Signature` et `X-Webhook-Timestamp`, corps brut inchangé. */
function request(
  rawBody: string,
  options: { secret?: string; timestamp?: number; headers?: Record<string, string> } = {},
): Request {
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const headers = options.headers ?? {
    'x-webhook-timestamp': String(timestamp),
    'x-webhook-signature': hmacSha256Hex(options.secret ?? SECRET, `${timestamp}.${rawBody}`),
    'x-webhook-event': 'transaction.success',
  };
  return new Request('http://localhost:3100/api/webhooks/payments/saaspay', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: rawBody,
  });
}

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  holder.registry = createRegistry({
    enabled: ['saaspay'],
    saaspay: { apiKey: API_KEY, webhookSecret: SECRET, environment: 'sandbox' },
  });
  logged.length = 0;
  applyPaymentEvent.mockReset().mockResolvedValue({
    outcome: 'confirmed',
    restaurant_id: RESTAURANT_ID,
    payment_id: PAYMENT_ID,
  });
  revalidateRestaurantPagesById.mockReset().mockResolvedValue(true);
});

describe('SasPay : paiement confirmé', () => {
  it('une notification signée « transaction.success » est appliquée sur le montant demandé, puis les pages sont invalidées', async () => {
    const response = await handlePaymentWebhook(request(success()), 'saaspay');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: 'confirmed' });
    expect(applyPaymentEvent).toHaveBeenCalledTimes(1);
    expect(applyPaymentEvent).toHaveBeenCalledWith({
      providerCode: 'saaspay',
      event: expect.objectContaining({
        type: 'payment.succeeded',
        eventId: `transaction.success:${TRANSACTION_ID}`,
        internalReference: REFERENCE,
        // 3 000 demandés : les 158 de frais déboursés en plus ne changent pas le montant confirmé.
        amountMinor: 3000,
        currencyCode: 'XOF',
        providerReference: null,
      }),
      requestId: expect.stringMatching(/^req_/),
    });
    expect(revalidateRestaurantPagesById).toHaveBeenCalledWith({ admin: true }, RESTAURANT_ID);
  });

  it('SasPay réessaie la même notification : chaque livraison donne le MÊME événement (la base garantit l’effet unique)', async () => {
    applyPaymentEvent
      .mockResolvedValueOnce({
        outcome: 'confirmed',
        restaurant_id: RESTAURANT_ID,
        payment_id: PAYMENT_ID,
      })
      .mockResolvedValue({ outcome: 'duplicate' });

    const statuses: number[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      statuses.push((await handlePaymentWebhook(request(success()), 'saaspay')).status);
    }

    expect(statuses).toEqual([200, 200, 200, 200, 200]);
    const events = applyPaymentEvent.mock.calls.map(
      (call) => (call[0] as { event: unknown }).event,
    );
    expect(events).toHaveLength(5);
    for (const event of events) expect(event).toEqual(events[0]);
    // Les pages ne sont invalidées qu'à la première livraison (les suivantes sont des doublons).
    expect(revalidateRestaurantPagesById).toHaveBeenCalledTimes(1);
  });

  it('sans notre référence, l’événement atteint quand même la base (conservé « ignoré » avec une trace d’audit)', async () => {
    applyPaymentEvent.mockResolvedValue({ outcome: 'ignored', reason: 'unknown_reference' });
    const response = await handlePaymentWebhook(request(success({ metadata: {} })), 'saaspay');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      outcome: 'ignored',
      reason: 'unknown_reference',
    });
    const { event } = applyPaymentEvent.mock.calls[0]![0] as {
      event: { internalReference: string };
    };
    expect(event.internalReference).toBe(`UNMATCHED-${TRANSACTION_ID}`);
    expect(revalidateRestaurantPagesById).not.toHaveBeenCalled();
  });

  it('le numéro de téléphone du payeur n’arrive ni à la base ni aux journaux', async () => {
    await handlePaymentWebhook(request(success()), 'saaspay');
    expect(JSON.stringify(applyPaymentEvent.mock.calls)).not.toContain(FAKE_PHONE);
    expect(JSON.stringify(logged)).not.toContain(FAKE_PHONE);
    expect(JSON.stringify(logged)).not.toContain(REFERENCE);
  });
});

describe('SasPay : événements sans objet', () => {
  it.each([
    'webhook.test',
    'settlement.success',
    'wallet_transfer.completed',
    'transaction.inconnu',
  ])(
    '« %s » signé répond 200 « ignoré » sans rien appliquer (sinon SasPay réessaierait)',
    async (name) => {
      const response = await handlePaymentWebhook(
        request(JSON.stringify({ event: name, data: { id: 'x' } })),
        'saaspay',
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        received: true,
        outcome: 'ignored',
        reason: 'not_a_payment_event',
      });
      expect(applyPaymentEvent).not.toHaveBeenCalled();
      expect(logged.some((entry) => entry.event === 'payment_webhook_ignored')).toBe(true);
    },
  );

  it('un événement sans objet mais NON signé n’est pas accepté : 401, comme tout le reste', async () => {
    const raw = JSON.stringify({ event: 'webhook.test', data: {} });
    const response = await handlePaymentWebhook(
      request(raw, { secret: 'un-autre-secret-de-plus-de-32-caracteres!' }),
      'saaspay',
    );
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('');
  });
});

describe('SasPay : authentification (la signature est la seule)', () => {
  it('refuse une signature falsifiée, absente, périmée ou du futur : 401 sans corps, rien d’appliqué', async () => {
    const now = Math.floor(Date.now() / 1000);
    const cases = [
      request(success(), { secret: 'un-autre-secret-de-plus-de-32-caracteres!' }),
      request(success(), { secret: API_KEY }),
      request(success(), { headers: {} }),
      request(success(), { timestamp: now - 3600 }),
      request(success(), { timestamp: now + 3600 }),
      request(success(), {
        headers: { 'x-webhook-signature': 'zz', 'x-webhook-timestamp': 'abc' },
      }),
    ];
    for (const attempt of cases) {
      const response = await handlePaymentWebhook(attempt, 'saaspay');
      expect(response.status).toBe(401);
      expect(await response.text()).toBe('');
    }
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('refuse un corps modifié après la signature (montant changé en route)', async () => {
    const signedBody = success();
    const tampered = signedBody.replace('"amount":"3000.00"', '"amount":"1.00"');
    expect(tampered).not.toBe(signedBody);
    const original = request(signedBody);
    const forged = new Request(original.url, {
      method: 'POST',
      headers: original.headers,
      body: tampered,
    });
    expect((await handlePaymentWebhook(forged, 'saaspay')).status).toBe(401);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('une signature valide mais un corps illisible répond 400', async () => {
    const response = await handlePaymentWebhook(request('pas du json'), 'saaspay');
    expect(response.status).toBe(400);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('un « succès » dont l’état n’est pas SUCCESS répond 400 et n’active rien', async () => {
    const response = await handlePaymentWebhook(request(success({ status: 'PENDING' })), 'saaspay');
    expect(response.status).toBe(400);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('une panne de la base répond 500 : SasPay réessaiera', async () => {
    applyPaymentEvent.mockRejectedValue(new Error('base indisponible'));
    expect((await handlePaymentWebhook(request(success()), 'saaspay')).status).toBe(500);
  });

  it('avec SasPay seul activé, le prestataire simulé n’existe pas (404)', async () => {
    expect((await handlePaymentWebhook(request(success()), 'mock')).status).toBe(404);
  });
});
