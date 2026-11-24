import { describe, expect, it } from 'vitest';
import { PAYMENT_METHODS } from '../methods';
import { signMockWebhook } from '../mock-signing';
import { MalformedEventError, type PaymentProvider } from '../provider';
import { MockProvider } from '../providers/mock';

/**
 * Banc de tests COMMUN à tout prestataire (docs/payments.md, section 12) : chaque adaptateur doit le passer. Il décrit ce que la
 * logique d'abonnement attend de l'interface, pas ce que fait un prestataire en particulier. Pour ajouter un prestataire, on
 * ajoute une entrée à `PROVIDERS` avec une fabrique de corps signés valides.
 */

const SECRET = 'essai-secret-prestataire-simule-0123456789';
const NOW = new Date('2026-11-24T10:00:00.000Z');
const NOW_SECONDS = Math.floor(NOW.getTime() / 1000);

type Harness = {
  name: string;
  make: () => PaymentProvider;
  /** Corps brut d'un événement de ce prestataire, et les en-têtes qui l'authentifient pour la date donnée. */
  signed: (body: object, timestampSeconds?: number) => { rawBody: string; headers: Headers };
  /** Corps brut d'un événement (sans signature), pour les tests d'interprétation. */
  event: (type: string, extra?: Record<string, unknown>) => string;
  /** Fabrique de la même signature avec un autre secret (falsification). */
  forged: (rawBody: string) => Headers;
};

const PROVIDERS: Harness[] = [
  {
    name: 'mock',
    make: () => new MockProvider(SECRET),
    signed: (body, timestampSeconds = NOW_SECONDS) => {
      const rawBody = JSON.stringify(body);
      return { rawBody, headers: new Headers(signMockWebhook(SECRET, rawBody, timestampSeconds)) };
    },
    event: (type, extra = {}) =>
      JSON.stringify({
        id: 'evt_1',
        type,
        reference: 'PAY-0123456789ABCDEF0123',
        provider_reference: 'mock_abc',
        amount: 3000,
        currency: 'XOF',
        ...extra,
      }),
    forged: (rawBody) =>
      new Headers(
        signMockWebhook('un-autre-secret-de-plus-de-32-caracteres!', rawBody, NOW_SECONDS),
      ),
  },
];

describe.each(PROVIDERS)('contrat du prestataire « $name »', (harness) => {
  const provider = harness.make();

  it('a un code stable de forme attendue par la base', () => {
    expect(provider.code).toMatch(/^[a-z][a-z0-9_]{1,31}$/);
  });

  it('dit quels moyens il encaisse, sans jamais lever d’erreur', () => {
    for (const method of PAYMENT_METHODS) {
      expect(typeof provider.supports({ method, countryIso2: 'SN', currencyCode: 'XOF' })).toBe(
        'boolean',
      );
    }
    expect(
      provider.supports({ method: 'inconnu' as never, countryIso2: 'SN', currencyCode: 'XOF' }),
    ).toBe(false);
  });

  it('crée un paiement avec une référence du prestataire et une adresse de redirection', async () => {
    const created = await provider.createPayment({
      internalReference: 'PAY-0123456789ABCDEF0123',
      amountMinor: 3000,
      currencyCode: 'XOF',
      method: 'wave',
      countryIso2: 'SN',
      description: 'Nearesto',
      returnUrl:
        'http://localhost:3100/fr/dashboard/subscriptions/return?ref=PAY-0123456789ABCDEF0123',
    });
    expect(created.providerReference.length).toBeGreaterThan(0);
    // Adresse absolue, ou chemin du site (prestataire simulé).
    expect(() => new URL(created.redirectUrl, 'http://localhost')).not.toThrow();
  });

  describe('verifyWebhook', () => {
    const body = { id: 'evt_1', type: 'payment.succeeded', reference: 'PAY-0123456789ABCDEF0123' };

    it('accepte une signature valide et récente', () => {
      const { rawBody, headers } = harness.signed(body);
      expect(provider.verifyWebhook({ rawBody, headers, now: NOW })).toEqual({ valid: true });
    });

    it('refuse une signature falsifiée (autre secret)', () => {
      const { rawBody } = harness.signed(body);
      const result = provider.verifyWebhook({
        rawBody,
        headers: harness.forged(rawBody),
        now: NOW,
      });
      expect(result.valid).toBe(false);
    });

    it('refuse un corps modifié après la signature (un seul octet)', () => {
      const { rawBody, headers } = harness.signed(body);
      const tampered = rawBody.replace('payment.succeeded', 'payment.succeedes');
      expect(provider.verifyWebhook({ rawBody: tampered, headers, now: NOW }).valid).toBe(false);
    });

    it('refuse une requête sans en-têtes de signature', () => {
      const { rawBody } = harness.signed(body);
      expect(provider.verifyWebhook({ rawBody, headers: new Headers(), now: NOW }).valid).toBe(
        false,
      );
    });

    it('refuse un horodatage trop ancien ou du futur, même avec une signature exacte', () => {
      const old = harness.signed(body, NOW_SECONDS - 301);
      expect(
        provider.verifyWebhook({ rawBody: old.rawBody, headers: old.headers, now: NOW }).valid,
      ).toBe(false);
      const future = harness.signed(body, NOW_SECONDS + 301);
      expect(
        provider.verifyWebhook({ rawBody: future.rawBody, headers: future.headers, now: NOW })
          .valid,
      ).toBe(false);
    });

    it('accepte un horodatage dans la fenêtre de 300 secondes', () => {
      const inside = harness.signed(body, NOW_SECONDS - 299);
      expect(
        provider.verifyWebhook({ rawBody: inside.rawBody, headers: inside.headers, now: NOW })
          .valid,
      ).toBe(true);
    });

    it('ne lève jamais d’erreur, même avec des en-têtes absurdes', () => {
      const headers = new Headers({ 'x-webhook-signature': 'zz', 'x-webhook-timestamp': 'abc' });
      expect(() => provider.verifyWebhook({ rawBody: '{}', headers, now: NOW })).not.toThrow();
      expect(provider.verifyWebhook({ rawBody: '{}', headers, now: NOW }).valid).toBe(false);
    });
  });

  describe('interpretEvent', () => {
    it.each([
      'payment.succeeded',
      'payment.failed',
      'payment.canceled',
      'payment.pending',
      'refund.succeeded',
      'refund.failed',
    ])('traduit « %s » en événement normalisé', (type) => {
      const event = provider.interpretEvent(harness.event(type));
      expect(event.type).toBe(type);
      expect(event.eventId).toBe('evt_1');
      expect(event.internalReference).toBe('PAY-0123456789ABCDEF0123');
      expect(event.amountMinor).toBe(3000);
      expect(event.currencyCode).toBe('XOF');
    });

    it('rend nuls les champs absents', () => {
      const event = provider.interpretEvent(
        JSON.stringify({
          id: 'evt_2',
          type: 'payment.failed',
          reference: 'PAY-0123456789ABCDEF0123',
        }),
      );
      expect(event.providerReference).toBeNull();
      expect(event.amountMinor).toBeNull();
      expect(event.currencyCode).toBeNull();
      expect(event.failureCode).toBeNull();
    });

    it('n’emporte AUCUNE donnée personnelle dans la charge utile conservée', () => {
      const raw = harness.event('payment.succeeded', {
        phone: '+221771234567',
        payer_name: 'Awa Diop',
        email: 'awa@example.test',
        card_number: '4242424242424242',
      });
      const event = provider.interpretEvent(raw);
      const stored = JSON.stringify(event);
      for (const secret of ['771234567', 'Awa', 'awa@example', '4242424242424242']) {
        expect(stored, secret).not.toContain(secret);
      }
    });

    it('refuse un corps illisible, un type inconnu, une référence mal formée et un montant négatif', () => {
      for (const raw of [
        'pas du json',
        '[]',
        '{}',
        harness.event('payment.inconnu'),
        harness.event('payment.succeeded', { reference: 'pas une référence !' }),
        harness.event('payment.succeeded', { amount: -5 }),
        harness.event('payment.succeeded', { amount: 12.5 }),
        harness.event('payment.succeeded', { currency: 'xof' }),
        harness.event('payment.succeeded', { id: '' }),
      ]) {
        expect(() => provider.interpretEvent(raw), raw).toThrow(MalformedEventError);
      }
    });
  });

  it('un remboursement, s’il est pris en charge, rend une référence de remboursement', async () => {
    if (!provider.refund) return;
    const refunded = await provider.refund({
      internalReference: 'PAY-0123456789ABCDEF0123',
      providerReference: 'mock_abc',
      amountMinor: 1000,
      currencyCode: 'XOF',
    });
    expect(refunded.providerRefundReference.length).toBeGreaterThan(0);
  });
});

describe('MockProvider', () => {
  it('refuse un secret trop court', () => {
    expect(() => new MockProvider('court')).toThrow();
  });

  it('renvoie le payeur sur la page de retour du site par un CHEMIN (aucun service externe, aucun port imposé)', async () => {
    const provider = new MockProvider(SECRET);
    const returnUrl =
      'http://localhost:3100/fr/dashboard/subscriptions/return?ref=PAY-0123456789ABCDEF0123';
    const created = await provider.createPayment({
      internalReference: 'PAY-0123456789ABCDEF0123',
      amountMinor: 3000,
      currencyCode: 'XOF',
      method: 'card',
      countryIso2: 'SN',
      description: 'Nearesto',
      returnUrl,
    });
    expect(created.redirectUrl).toBe(
      '/fr/dashboard/subscriptions/return?ref=PAY-0123456789ABCDEF0123',
    );
    expect(created.providerReference).toMatch(/^mock_[0-9a-f]{16}$/);
  });

  it('refuse un remboursement de montant nul', async () => {
    const provider = new MockProvider(SECRET);
    await expect(
      provider.refund({
        internalReference: 'PAY-0123456789ABCDEF0123',
        providerReference: 'mock_abc',
        amountMinor: 0,
        currencyCode: 'XOF',
      }),
    ).rejects.toThrow();
  });
});
