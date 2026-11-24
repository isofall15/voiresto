import { describe, expect, it } from 'vitest';
import {
  addMonthsUtc,
  computeCoverage,
  formatMinorAmount,
  selectPricePlan,
  type PricePlan,
} from '../pricing';

const NOW = new Date('2026-11-24T10:00:00.000Z');

function plan(overrides: Partial<PricePlan> = {}): PricePlan {
  return {
    id: 'plan-xof',
    planCode: 'restaurant_base',
    currencyCode: 'XOF',
    amountMinor: 3000,
    periodMonths: 1,
    effectiveFrom: '2026-11-19T00:00:00.000Z',
    effectiveTo: null,
    isActive: true,
    ...overrides,
  };
}

const GRID: PricePlan[] = [
  plan(),
  plan({ id: 'plan-xaf', currencyCode: 'XAF', amountMinor: 3000 }),
  plan({ id: 'plan-ghs', currencyCode: 'GHS', amountMinor: 6000 }),
  plan({ id: 'plan-ngn', currencyCode: 'NGN', amountMinor: 450000 }),
];

describe('selectPricePlan : le prix suit la devise du pays', () => {
  it.each([
    ['XOF', 'plan-xof', 3000],
    ['XAF', 'plan-xaf', 3000],
    ['GHS', 'plan-ghs', 6000],
    ['NGN', 'plan-ngn', 450000],
  ])('devise %s : version %s, montant %i en unité minimale', (currencyCode, id, amountMinor) => {
    const selected = selectPricePlan(GRID, { currencyCode, now: NOW });
    expect(selected?.id).toBe(id);
    expect(selected?.amountMinor).toBe(amountMinor);
  });

  it('ne convertit jamais : une devise sans grille n’a pas de prix', () => {
    expect(selectPricePlan(GRID, { currencyCode: 'EUR', now: NOW })).toBeNull();
    expect(selectPricePlan([], { currencyCode: 'XOF', now: NOW })).toBeNull();
  });

  it('ignore une version inactive, d’un autre produit ou d’une autre période', () => {
    expect(
      selectPricePlan([plan({ isActive: false })], { currencyCode: 'XOF', now: NOW }),
    ).toBeNull();
    expect(
      selectPricePlan([plan({ planCode: 'sponsorship' })], { currencyCode: 'XOF', now: NOW }),
    ).toBeNull();
    expect(
      selectPricePlan([plan({ periodMonths: 6 })], { currencyCode: 'XOF', now: NOW }),
    ).toBeNull();
  });

  it('respecte la validité : pas avant son début, pas à partir de sa fin (fin exclue)', () => {
    expect(
      selectPricePlan([plan({ effectiveFrom: '2026-12-01T00:00:00.000Z' })], {
        currencyCode: 'XOF',
        now: NOW,
      }),
    ).toBeNull();
    expect(
      selectPricePlan([plan({ effectiveTo: '2026-11-24T10:00:00.000Z' })], {
        currencyCode: 'XOF',
        now: NOW,
      }),
    ).toBeNull();
    expect(
      selectPricePlan([plan({ effectiveTo: '2026-11-24T10:00:00.001Z' })], {
        currencyCode: 'XOF',
        now: NOW,
      }),
    ).not.toBeNull();
    expect(
      selectPricePlan([plan({ effectiveFrom: '2026-11-24T10:00:00.000Z' })], {
        currencyCode: 'XOF',
        now: NOW,
      }),
    ).not.toBeNull();
  });

  it('refuse un montant qui n’est pas un entier strictement positif', () => {
    for (const amountMinor of [0, -3000, 3000.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        selectPricePlan([plan({ amountMinor })], { currencyCode: 'XOF', now: NOW }),
        String(amountMinor),
      ).toBeNull();
    }
  });

  it('prend la version la plus récente quand une ancienne est encore ouverte', () => {
    const old = plan({ id: 'old', amountMinor: 2500, effectiveFrom: '2026-01-01T00:00:00.000Z' });
    const recent = plan({
      id: 'recent',
      amountMinor: 3000,
      effectiveFrom: '2026-11-19T00:00:00.000Z',
    });
    expect(selectPricePlan([old, recent], { currencyCode: 'XOF', now: NOW })?.id).toBe('recent');
  });
});

describe('addMonthsUtc : comme PostgreSQL', () => {
  const add = (iso: string, months = 1) => addMonthsUtc(new Date(iso), months).toISOString();

  it('ajoute un mois en conservant le jour et l’heure', () => {
    expect(add('2026-11-24T10:00:00.000Z')).toBe('2026-12-24T10:00:00.000Z');
  });

  it('passe d’une année à l’autre', () => {
    expect(add('2026-12-15T08:30:00.000Z')).toBe('2027-01-15T08:30:00.000Z');
  });

  it('ramène le jour à la fin du mois d’arrivée (31 janvier + 1 mois)', () => {
    expect(add('2026-01-31T00:00:00.000Z')).toBe('2026-02-28T00:00:00.000Z');
    expect(add('2028-01-31T00:00:00.000Z')).toBe('2028-02-29T00:00:00.000Z');
    expect(add('2026-03-31T12:00:00.000Z')).toBe('2026-04-30T12:00:00.000Z');
  });

  it('ajoute plusieurs mois', () => {
    expect(add('2026-11-30T00:00:00.000Z', 3)).toBe('2027-02-28T00:00:00.000Z');
  });

  it('ne modifie pas la date reçue', () => {
    const date = new Date('2026-11-24T10:00:00.000Z');
    addMonthsUtc(date, 1);
    expect(date.toISOString()).toBe('2026-11-24T10:00:00.000Z');
  });
});

describe('computeCoverage : renouvellement sans jour perdu', () => {
  it('un premier paiement commence à la confirmation', () => {
    const { from, to } = computeCoverage({
      now: NOW,
      subscriptionStatus: 'pending',
      expiresAt: null,
      periodMonths: 1,
    });
    expect(from.toISOString()).toBe('2026-11-24T10:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-24T10:00:00.000Z');
  });

  it('un renouvellement AVANT l’échéance commence à l’échéance', () => {
    const { from, to } = computeCoverage({
      now: NOW,
      subscriptionStatus: 'active',
      expiresAt: '2026-12-01T00:00:00.000Z',
      periodMonths: 1,
    });
    expect(from.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(to.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('un paiement APRÈS l’expiration commence à la confirmation', () => {
    const { from } = computeCoverage({
      now: NOW,
      subscriptionStatus: 'expired',
      expiresAt: '2026-10-01T00:00:00.000Z',
      periodMonths: 1,
    });
    expect(from.toISOString()).toBe(NOW.toISOString());
  });

  it('un abonnement « actif » dont l’échéance est déjà passée commence à la confirmation', () => {
    const { from } = computeCoverage({
      now: NOW,
      subscriptionStatus: 'active',
      expiresAt: '2026-11-01T00:00:00.000Z',
      periodMonths: 1,
    });
    expect(from.toISOString()).toBe(NOW.toISOString());
  });
});

describe('formatMinorAmount', () => {
  it('le franc CFA n’a pas de décimale : 3000 est 3 000 FCFA', () => {
    const text = formatMinorAmount(3000, 'XOF', 0, 'fr').replace(/\s/g, ' ');
    expect(text).toMatch(/^3 000\s?(F\s?CFA|FCFA|CFA)/);
    expect(text).not.toContain(',');
  });

  it('une devise à deux décimales divise par cent (4 500,00 en unité minimale 450000)', () => {
    expect(formatMinorAmount(450000, 'NGN', 2, 'en')).toContain('4,500.00');
  });

  it('ne donne jamais de flottant approximatif', () => {
    expect(formatMinorAmount(1999, 'GHS', 2, 'en')).toContain('19.99');
  });
});
