import { describe, expect, it } from 'vitest';
import { paymentEventSchema, PAYMENT_EVENT_TYPES } from '../webhook-event';

const valid = {
  eventId: 'evt_1',
  type: 'payment.succeeded',
  internalReference: 'PAY-0123456789ABCDEF0123',
  providerReference: 'mock_abc',
  amountMinor: 3000,
  currencyCode: 'XOF',
  failureCode: null,
  payload: { type: 'payment.succeeded', amount: 3000, currency: 'XOF' },
};

describe('schéma de l’événement normalisé', () => {
  it('accepte un événement complet et chacun des six types', () => {
    expect(paymentEventSchema.safeParse(valid).success).toBe(true);
    for (const type of PAYMENT_EVENT_TYPES) {
      expect(paymentEventSchema.safeParse({ ...valid, type }).success, type).toBe(true);
    }
  });

  it('est strict : un champ en plus est refusé (aucune donnée glissée par un adaptateur)', () => {
    expect(paymentEventSchema.safeParse({ ...valid, phone: '+221771234567' }).success).toBe(false);
  });

  it.each([
    ['identifiant vide', { eventId: '' }],
    ['identifiant avec caractère de contrôle', { eventId: 'evt\u0000' }],
    ['identifiant trop long', { eventId: 'e'.repeat(201) }],
    ['type inconnu', { type: 'payment.refunded' }],
    ['référence interne trop courte', { internalReference: 'PAY-1' }],
    ['référence interne avec espace', { internalReference: 'PAY 0123456789ABCDEF' }],
    ['référence du prestataire trop longue', { providerReference: 'r'.repeat(121) }],
    ['montant négatif', { amountMinor: -1 }],
    ['montant décimal', { amountMinor: 10.5 }],
    ['montant non sûr', { amountMinor: Number.MAX_SAFE_INTEGER + 2 }],
    ['devise en minuscules', { currencyCode: 'xof' }],
    ['devise de quatre lettres', { currencyCode: 'XOFF' }],
    ['code d’échec en majuscules', { failureCode: 'INSUFFICIENT' }],
    ['charge utile avec un objet imbriqué', { payload: { a: { b: 1 } } }],
    ['charge utile avec une clé invalide', { payload: { Clé: 1 } }],
    [
      'charge utile trop grande',
      {
        payload: Object.fromEntries(
          Array.from({ length: 30 }, (_, i) => [`k${i}`, 'x'.repeat(190)]),
        ),
      },
    ],
  ])('refuse : %s', (_label, override) => {
    expect(paymentEventSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });

  it('accepte un montant nul absent (événement d’échec sans montant)', () => {
    expect(
      paymentEventSchema.safeParse({
        ...valid,
        type: 'payment.failed',
        amountMinor: null,
        currencyCode: null,
      }).success,
    ).toBe(true);
  });
});
