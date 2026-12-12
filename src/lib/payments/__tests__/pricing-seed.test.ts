import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Tarifs de départ (supabase/seed/003_pricing_plans.sql) : règle du propriétaire du 22/11/2026 : le MÊME tarif partout,
// 2 000 FCFA (décision du 12/12/2026, à la place de 3 000) ou son équivalent en monnaie locale, arrondi AU-DESSUS à une valeur
// ronde (deux chiffres significatifs).
// Ces tests relisent le fichier : aucune base de données n'est nécessaire (la base est contrôlée par pgTAP : 07 et 10).

const root = path.join(__dirname, '..', '..', '..', '..');
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');
const pricing = read('supabase/seed/003_pricing_plans.sql');
const currenciesSeed = read('supabase/seed/001_currencies.sql');
const countriesSeed = read('supabase/seed/002_countries.sql');

type Price = {
  currency: string;
  amountMinor: number;
  periodMonths: number;
  effectiveFrom: string;
  active: boolean;
};

const prices: Price[] = [
  ...pricing.matchAll(
    /\('restaurant_base', '([A-Z]{3})', (\d+), (\d+), '([^']+)', (true|false)\)/g,
  ),
].map((match) => ({
  currency: match[1]!,
  amountMinor: Number(match[2]),
  periodMonths: Number(match[3]),
  effectiveFrom: match[4]!,
  active: match[5] === 'true',
}));

const decimals = new Map(
  [...currenciesSeed.matchAll(/\('([A-Z]{3})', '[^']*', (\d)\)/g)].map((match) => [
    match[1]!,
    Number(match[2]),
  ]),
);

/** Arrondi AU-DESSUS à deux chiffres significatifs (la règle du propriétaire). */
function roundUpTwoDigits(value: number): number {
  const exponent = Math.floor(Math.log10(value));
  const step = 10 ** Math.max(exponent - 1, 0);
  return Math.ceil(value / step - 1e-9) * step;
}

/** Nombre de chiffres significatifs d'un entier (zéros de fin exclus). */
const significantDigits = (value: number) => String(value).replace(/0+$/, '').length;

describe('tarifs de départ : un tarif actif par devise', () => {
  it('chaque devise de la table des devises a exactement un tarif de base actif d’un mois', () => {
    expect(decimals.size).toBe(12);
    for (const currency of decimals.keys()) {
      const rows = prices.filter((price) => price.currency === currency);
      expect(rows, currency).toHaveLength(1);
      expect(rows[0], currency).toMatchObject({ periodMonths: 1, active: true });
    }
    expect(prices).toHaveLength(12);
  });

  it('chaque pays du cahier a un tarif dans sa devise (un restaurateur peut payer partout)', () => {
    const countryCurrencies = [
      ...countriesSeed.matchAll(/'optional', (?:true|false), '[a-z]+'\)/g),
    ];
    expect(countryCurrencies).toHaveLength(24);
    const used = new Set(
      [...countriesSeed.matchAll(/'\d+', '([A-Z]{3})', '[A-Za-z_]+\/[A-Za-z_\-]+'/g)].map(
        (match) => match[1]!,
      ),
    );
    expect(used.size).toBe(12);
    for (const currency of used) {
      expect(
        prices.some((price) => price.currency === currency && price.active),
        currency,
      ).toBe(true);
    }
  });

  it('XOF et XAF : exactement 2 000 (le franc CFA n’a pas de décimale)', () => {
    for (const currency of ['XOF', 'XAF']) {
      expect(decimals.get(currency)).toBe(0);
      expect(prices.find((price) => price.currency === currency)?.amountMinor).toBe(2000);
    }
  });

  it('les montants sont des entiers positifs dans l’unité minimale, avec deux chiffres significatifs au plus (valeur ronde)', () => {
    for (const price of prices) {
      expect(Number.isInteger(price.amountMinor), price.currency).toBe(true);
      expect(price.amountMinor, price.currency).toBeGreaterThan(0);
      if (price.currency === 'XOF' || price.currency === 'XAF') continue; // 2 000 : tarif décidé
      expect(significantDigits(price.amountMinor), price.currency).toBeLessThanOrEqual(2);
    }
  });
});

describe('tarifs de départ : le prix suit le taux documenté dans le fichier', () => {
  // Lignes du tableau en commentaire : « -- NGN     Nigeria     2,233024   6 699,07 NGN   6 700 NGN   +0,0 % ».
  const documented = [
    ...pricing.matchAll(
      /^--\s+([A-Z]{3})\s+\S+\s+(\d+,\d+)\s+[\d ]+,\d+\s+[A-Z]{3}\s+([\d ]+)\s+[A-Z]{3}\s+\+/gm,
    ),
  ].map((match) => ({
    currency: match[1]!,
    rate: Number(match[2]!.replace(',', '.')),
    retained: Number(match[3]!.replace(/\s/g, '')),
  }));

  it('les dix devises hors franc CFA sont documentées (taux, prix exact, prix retenu)', () => {
    expect(documented.map((row) => row.currency).sort()).toEqual(
      ['CDF', 'GHS', 'GNF', 'KES', 'MWK', 'NGN', 'RWF', 'TZS', 'UGX', 'ZMW'].sort(),
    );
    expect(pricing).toContain('ExchangeRate-API');
    expect(pricing).toContain('22/11/2026');
  });

  it('le prix enregistré est exactement 2 000 FCFA × taux, arrondi au-dessus à deux chiffres, et égal à celui du tableau', () => {
    for (const row of documented) {
      const major = roundUpTwoDigits(2000 * row.rate);
      expect(row.retained, `${row.currency} (tableau)`).toBe(major);
      const stored = prices.find((price) => price.currency === row.currency)!;
      expect(stored.amountMinor, `${row.currency} (enregistré)`).toBe(
        major * 10 ** decimals.get(row.currency)!,
      );
    }
  });

  it('le prix n’est jamais inférieur à l’équivalent exact de 2 000 FCFA, et reste à moins de 7 % au-dessus', () => {
    for (const row of documented) {
      const stored = prices.find((price) => price.currency === row.currency)!;
      const major = stored.amountMinor / 10 ** decimals.get(row.currency)!;
      const exact = 2000 * row.rate;
      expect(major, row.currency).toBeGreaterThanOrEqual(exact);
      expect(major / exact - 1, row.currency).toBeLessThan(0.07);
    }
  });
});

describe('tarifs de départ : script rejouable', () => {
  it('idempotent : une version de prix n’est jamais réécrite', () => {
    expect(pricing).toContain(
      'on conflict (plan_code, currency_code, period_months, effective_from) do nothing;',
    );
    expect(pricing).not.toMatch(/\bupdate\b\s+public\./i);
    expect(pricing).not.toMatch(/\bdelete\b/i);
  });

  it('chaque version porte une date de début de validité', () => {
    for (const price of prices) {
      expect(price.effectiveFrom, price.currency).toMatch(/^2026-12-12 00:00:00\+00$/);
    }
  });
});
