import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signMockWebhook } from '@/lib/payments/mock-signing';
import { createRegistry, type PaymentRegistry } from '@/lib/payments/registry';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

const SECRET = 'essai-secret-prestataire-simule-0123456789';
const REFERENCE = 'PAY-0123456789ABCDEF0123';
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

// La chaîne de contrôles (pipeline) importe les gardes d'authentification : inutiles ici (le webhook n'a pas de session).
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

const { handlePaymentWebhook, MAX_WEBHOOK_BODY_BYTES } = await import('../services/webhook-route');

function body(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: 'evt_1',
    type: 'payment.succeeded',
    reference: REFERENCE,
    provider_reference: 'mock_abc',
    amount: 3000,
    currency: 'XOF',
    ...overrides,
  });
}

function request(
  rawBody: string,
  headers: Record<string, string> = signMockWebhook(SECRET, rawBody),
): Request {
  return new Request('http://localhost:3100/api/webhooks/payments/mock', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: rawBody,
  });
}

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  holder.registry = createRegistry({ enabled: ['mock'], mockSecret: SECRET });
  logged.length = 0;
  applyPaymentEvent.mockReset().mockResolvedValue({
    outcome: 'confirmed',
    restaurant_id: RESTAURANT_ID,
    payment_id: PAYMENT_ID,
  });
  revalidateRestaurantPagesById.mockReset().mockResolvedValue(true);
});

describe('prestataire', () => {
  it('un prestataire inconnu répond 404, sans rien lire ni traiter', async () => {
    const response = await handlePaymentWebhook(request(body()), 'saaspay');
    expect(response.status).toBe(404);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('un prestataire connu mais non activé (simulé en production) répond 404', async () => {
    holder.registry = createRegistry({ enabled: [] });
    expect((await handlePaymentWebhook(request(body()), 'mock')).status).toBe(404);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it.each(['', 'MOCK', 'mock/../x', '1mock', 'm', '__proto__', 'a'.repeat(40)])(
    'un code mal formé « %s » répond 404',
    async (code) => {
      expect((await handlePaymentWebhook(request(body()), code)).status).toBe(404);
    },
  );
});

describe('signature (aucune session : la signature est la seule authentification)', () => {
  it('une signature valide est traitée et répond 200', async () => {
    const response = await handlePaymentWebhook(request(body()), 'mock');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: 'confirmed' });
    expect(applyPaymentEvent).toHaveBeenCalledWith({
      providerCode: 'mock',
      event: expect.objectContaining({
        eventId: 'evt_1',
        type: 'payment.succeeded',
        internalReference: REFERENCE,
        amountMinor: 3000,
      }),
      requestId: expect.stringMatching(/^req_/),
    });
  });

  it('une signature ABSENTE répond 401 sans corps, et rien n’est traité', async () => {
    const response = await handlePaymentWebhook(request(body(), {}), 'mock');
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('');
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('une signature FALSIFIÉE (autre secret) répond 401 sans corps', async () => {
    const raw = body();
    const forged = signMockWebhook('un-autre-secret-de-plus-de-32-caracteres!', raw);
    const response = await handlePaymentWebhook(request(raw, forged), 'mock');
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('');
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('un corps modifié après la signature (montant changé) répond 401', async () => {
    const signed = signMockWebhook(SECRET, body());
    const response = await handlePaymentWebhook(request(body({ amount: 1 }), signed), 'mock');
    expect(response.status).toBe(401);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('un horodatage périmé (rejeu d’une vieille requête signée) répond 401', async () => {
    const raw = body();
    const stale = signMockWebhook(SECRET, raw, Math.floor(Date.now() / 1000) - 600);
    const response = await handlePaymentWebhook(request(raw, stale), 'mock');
    expect(response.status).toBe(401);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('le motif du refus va aux journaux, jamais à l’appelant ; ni corps ni signature n’y figurent', async () => {
    const raw = body();
    const response = await handlePaymentWebhook(
      request(raw, { ...signMockWebhook('un-autre-secret-de-plus-de-32-caracteres!', raw) }),
      'mock',
    );
    expect(await response.text()).toBe('');
    const rejected = logged.find((entry) => entry.event === 'payment_webhook_rejected');
    expect(rejected?.fields).toMatchObject({ provider: 'mock', reason: 'bad_signature' });
    const everything = JSON.stringify(logged);
    expect(everything).not.toContain(REFERENCE);
    expect(everything).not.toContain(SECRET);
    expect(everything).not.toContain(signMockWebhook(SECRET, raw)['x-webhook-signature']);
  });
});

describe('corps de la requête', () => {
  it('un corps illisible mais bien signé répond 400', async () => {
    const raw = 'pas du json';
    expect((await handlePaymentWebhook(request(raw), 'mock')).status).toBe(400);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('un événement hors schéma (type inconnu, montant négatif) répond 400', async () => {
    expect(
      (await handlePaymentWebhook(request(body({ type: 'payment.inconnu' })), 'mock')).status,
    ).toBe(400);
    expect((await handlePaymentWebhook(request(body({ amount: -5 })), 'mock')).status).toBe(400);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('un corps trop gros répond 413 (en-tête de taille déclarée)', async () => {
    const raw = body();
    const big = new Request('http://localhost:3100/api/webhooks/payments/mock', {
      method: 'POST',
      headers: {
        'content-length': String(MAX_WEBHOOK_BODY_BYTES + 1),
        ...signMockWebhook(SECRET, raw),
      },
      body: raw,
    });
    expect((await handlePaymentWebhook(big, 'mock')).status).toBe(413);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('un corps trop gros répond 413 même sans en-tête de taille (lecture interrompue)', async () => {
    const raw = body({ id: 'x'.repeat(MAX_WEBHOOK_BODY_BYTES + 10) });
    const response = await handlePaymentWebhook(request(raw), 'mock');
    expect(response.status).toBe(413);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });

  it('une requête sans corps répond 401 (signature impossible) et non une erreur interne', async () => {
    const empty = new Request('http://localhost:3100/api/webhooks/payments/mock', {
      method: 'POST',
    });
    expect((await handlePaymentWebhook(empty, 'mock')).status).toBe(401);
  });
});

describe('limitation de débit', () => {
  it('répond 429 avec Retry-After au-delà de 600 requêtes par minute et par adresse', async () => {
    for (let call = 0; call < 600; call += 1) {
      const response = await handlePaymentWebhook(request(body(), {}), 'mock');
      expect(response.status).toBe(401);
    }
    const limited = await handlePaymentWebhook(request(body()), 'mock');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(applyPaymentEvent).not.toHaveBeenCalled();
  });
});

describe('traitement', () => {
  it('un événement en doublon répond 200 : le prestataire cesse de réessayer', async () => {
    applyPaymentEvent.mockResolvedValue({ outcome: 'duplicate' });
    const response = await handlePaymentWebhook(request(body()), 'mock');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: 'duplicate' });
    expect(revalidateRestaurantPagesById).not.toHaveBeenCalled();
  });

  it('un événement ignoré (montant différent, référence inconnue) répond 200 avec son motif', async () => {
    applyPaymentEvent.mockResolvedValue({ outcome: 'ignored', reason: 'amount_mismatch' });
    const response = await handlePaymentWebhook(request(body()), 'mock');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      outcome: 'ignored',
      reason: 'amount_mismatch',
    });
    expect(revalidateRestaurantPagesById).not.toHaveBeenCalled();
  });

  it('une panne de la base répond 500 : le prestataire réessaiera (le traitement est idempotent)', async () => {
    applyPaymentEvent.mockRejectedValue(new Error('Traitement du webhook impossible (code 57P01)'));
    const response = await handlePaymentWebhook(request(body()), 'mock');
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('');
  });

  it('invalide les pages publiques du restaurant après une confirmation, et seulement alors', async () => {
    await handlePaymentWebhook(request(body()), 'mock');
    expect(revalidateRestaurantPagesById).toHaveBeenCalledTimes(1);
    expect(revalidateRestaurantPagesById).toHaveBeenCalledWith({ admin: true }, RESTAURANT_ID);

    revalidateRestaurantPagesById.mockClear();
    applyPaymentEvent.mockResolvedValue({ outcome: 'failed', restaurant_id: RESTAURANT_ID });
    await handlePaymentWebhook(request(body({ type: 'payment.failed' })), 'mock');
    expect(revalidateRestaurantPagesById).not.toHaveBeenCalled();
  });

  it('un échec de l’invalidation n’annule pas la réponse', async () => {
    revalidateRestaurantPagesById.mockRejectedValue(new Error('cache indisponible'));
    expect((await handlePaymentWebhook(request(body()), 'mock')).status).toBe(200);
    expect(logged.some((entry) => entry.event === 'payment_webhook_revalidate_failed')).toBe(true);
  });

  it('ne journalise ni le corps, ni la référence de paiement, ni le secret', async () => {
    await handlePaymentWebhook(request(body()), 'mock');
    const processed = logged.find((entry) => entry.event === 'payment_webhook_processed');
    expect(processed?.fields).toMatchObject({
      provider: 'mock',
      eventType: 'payment.succeeded',
      outcome: 'confirmed',
    });
    const everything = JSON.stringify(logged);
    expect(everything).not.toContain(REFERENCE);
    expect(everything).not.toContain('mock_abc');
    expect(everything).not.toContain(SECRET);
  });

  it('ne lit aucune session : aucune dépendance aux cookies ni à l’authentification', async () => {
    const response = await handlePaymentWebhook(
      new Request('http://localhost:3100/api/webhooks/payments/mock', {
        method: 'POST',
        headers: { cookie: 'sb-essai-auth-token=faux', ...signMockWebhook(SECRET, body()) },
        body: body(),
      }),
      'mock',
    );
    expect(response.status).toBe(200);
  });
});
