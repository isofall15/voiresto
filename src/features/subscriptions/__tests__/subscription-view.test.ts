import { describe, expect, it } from 'vitest';
import { cardAction, formatDay, PAYMENT_STATUS_VIEW } from '../services/subscription-view';

describe('cardAction : le bouton proposé suit la règle de la base', () => {
  it.each([
    ['pending_payment', 'pending', 'pay'],
    ['pending_payment', 'payment_failed', 'pay'],
    ['active', 'canceled', 'pay'],
    ['active', 'active', 'renew'],
    ['active', 'expired', 'renew'],
    // Phase 19 : l'expiration désactive le restaurant ; son propriétaire garde l'accès et peut renouveler à tout moment.
    ['inactive', 'expired', 'renew'],
  ] as const)('restaurant « %s », abonnement « %s » : %s', (restaurant, subscription, expected) => {
    expect(cardAction(restaurant, subscription)).toBe(expected);
  });

  it.each([
    ['draft', 'pending'],
    // Désactivé volontairement (l'abonnement n'est pas expiré) : aucun bouton, comme avant la phase 19.
    ['inactive', 'active'],
    ['inactive', 'pending'],
    ['inactive', 'suspended'],
    ['suspended', 'expired'],
    ['suspended', 'suspended'],
    ['archived', 'active'],
    ['active', 'suspended'],
  ] as const)(
    'aucun bouton pour un restaurant « %s » et un abonnement « %s »',
    (restaurant, subscription) => {
      expect(cardAction(restaurant, subscription)).toBeNull();
    },
  );
});

describe('PAYMENT_STATUS_VIEW', () => {
  it('chaque état a un pictogramme et une teinte, tous les états sont couverts', () => {
    expect(Object.keys(PAYMENT_STATUS_VIEW).sort()).toEqual([
      'canceled',
      'failed',
      'partially_refunded',
      'pending',
      'refunded',
      'succeeded',
    ]);
    for (const view of Object.values(PAYMENT_STATUS_VIEW)) {
      expect(view.icon).toBeTruthy();
      expect(view.tone).toBeTruthy();
    }
  });

  it('« en attente » et « payé » ne se confondent pas (pictogrammes distincts)', () => {
    expect(PAYMENT_STATUS_VIEW.pending.icon).not.toBe(PAYMENT_STATUS_VIEW.succeeded.icon);
    expect(PAYMENT_STATUS_VIEW.failed.icon).not.toBe(PAYMENT_STATUS_VIEW.succeeded.icon);
  });
});

describe('formatDay', () => {
  it('formate en UTC dans la langue de l’interface (pas de décalage de fuseau)', () => {
    expect(formatDay('2026-12-24T23:30:00.000Z', 'fr')).toBe('24 décembre 2026');
    expect(formatDay('2026-12-24T23:30:00.000Z', 'en')).toBe('December 24, 2026');
  });
});
