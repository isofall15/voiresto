import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CURRENCY_DECIMALS,
  currencyDecimals,
  decimalStringToMinor,
  minorToDecimalString,
} from '../amounts';

describe('minorToDecimalString', () => {
  it('écrit un montant sans décimale tel quel (franc CFA)', () => {
    expect(minorToDecimalString(3000, 0)).toBe('3000');
    expect(minorToDecimalString(0, 0)).toBe('0');
  });

  it('place la virgule selon les décimales de la devise', () => {
    expect(minorToDecimalString(670000, 2)).toBe('6700.00');
    expect(minorToDecimalString(5, 2)).toBe('0.05');
    expect(minorToDecimalString(0, 2)).toBe('0.00');
    expect(minorToDecimalString(123456789, 2)).toBe('1234567.89');
  });

  it('refuse un montant négatif, fractionnaire ou non sûr, et des décimales absurdes', () => {
    expect(() => minorToDecimalString(-1, 0)).toThrow(RangeError);
    expect(() => minorToDecimalString(1.5, 0)).toThrow(RangeError);
    expect(() => minorToDecimalString(Number.MAX_SAFE_INTEGER + 1, 0)).toThrow(RangeError);
    expect(() => minorToDecimalString(100, -1)).toThrow(RangeError);
    expect(() => minorToDecimalString(100, 9)).toThrow(RangeError);
  });
});

describe('decimalStringToMinor', () => {
  it('lit les montants de SasPay (chaîne décimale en unité principale)', () => {
    expect(decimalStringToMinor('3000.00', 0)).toBe(3000);
    expect(decimalStringToMinor('3000', 0)).toBe(3000);
    expect(decimalStringToMinor('3158.00', 0)).toBe(3158);
    expect(decimalStringToMinor('6700.00', 2)).toBe(670000);
    expect(decimalStringToMinor('67', 2)).toBe(6700);
    expect(decimalStringToMinor('0.05', 2)).toBe(5);
  });

  it('refuse de tronquer une fraction qui compte (jamais d’arrondi silencieux)', () => {
    expect(decimalStringToMinor('3000.50', 0)).toBeNull();
    expect(decimalStringToMinor('3000.01', 0)).toBeNull();
    expect(decimalStringToMinor('67.005', 2)).toBeNull();
  });

  it('refuse tout ce qui n’est pas un montant exact', () => {
    for (const value of [
      '',
      'abc',
      '-5',
      '+5',
      '1e3',
      '1,5',
      ' 5',
      '5 ',
      '.5',
      '5.',
      '0x10',
      'NaN',
      '1'.repeat(16),
    ]) {
      expect(decimalStringToMinor(value, 2), value).toBeNull();
    }
  });

  it('fait l’aller-retour sans perte', () => {
    for (const [minor, decimals] of [
      [3000, 0],
      [670000, 2],
      [1, 2],
      [999999999, 2],
    ] as const) {
      expect(decimalStringToMinor(minorToDecimalString(minor, decimals), decimals)).toBe(minor);
    }
  });
});

describe('CURRENCY_DECIMALS', () => {
  it('ne devine jamais une devise inconnue', () => {
    expect(currencyDecimals('XOF')).toBe(0);
    expect(currencyDecimals('NGN')).toBe(2);
    expect(currencyDecimals('USD')).toBeNull();
    expect(currencyDecimals('__proto__')).toBeNull();
    expect(currencyDecimals('constructor')).toBeNull();
  });

  it('est identique aux décimales du fichier de départ de la base (aucune dérive)', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase/seed/001_currencies.sql'), 'utf8');
    const fromSeed: Record<string, number> = {};
    for (const match of sql.matchAll(/\('([A-Z]{3})',\s*'[^']*',\s*(\d)\)/g)) {
      fromSeed[match[1]!] = Number(match[2]);
    }
    expect(Object.keys(fromSeed).length).toBeGreaterThanOrEqual(12);
    expect(CURRENCY_DECIMALS).toEqual(fromSeed);
  });
});
