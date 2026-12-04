import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { formatAge } from '@/features/geolocation/services/format-age';
import { formatDistance } from '@/features/search/services/distance';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { locales, type Locale } from './config';
import { formatHourRange, formatLongDate, formatServiceTime, intlLocale } from './formats';
import ar from '../messages/ar.json';
import en from '../messages/en.json';
import es from '../messages/es.json';
import fr from '../messages/fr.json';
import pt from '../messages/pt.json';

// Formats écrits selon la langue (prompt 23). Les espaces insécables et les marques de direction varient d'une version d'ICU
// à l'autre : on les uniformise avant de comparer.
const plain = (text: string) => text.replace(/[   ]/g, ' ').replace(/[‎‏؜]/g, '');
const ARABIC_INDIC_DIGITS = /[٠-٩۰-۹]/;
const ISOLATES = /[⁨⁩]/;

describe('montants', () => {
  it.each([
    ['XOF', 'fr', /^3 000 F ?CFA$/],
    ['XOF', 'en', /^F ?CFA ?3,000$/],
    ['XOF', 'es', /3000/],
    ['XOF', 'pt', /3\.000/],
    ['XOF', 'ar', /3,000 F ?CFA/],
    ['XAF', 'fr', /^3 000 F ?CFA$/],
    ['XAF', 'ar', /3,000 F ?CFA/],
  ] as const)('%s en « %s » : sans décimales', (currency, locale, expected) => {
    expect(plain(formatMinorAmount(3000, currency, 0, locale))).toMatch(expected);
  });

  it.each([
    ['GHS', 'fr', '25,50'],
    ['GHS', 'en', '25.50'],
    ['NGN', 'en', '25.50'],
    ['CDF', 'ar', '25.50'],
  ] as const)('%s en « %s » : deux décimales', (currency, locale, expected) => {
    const text = plain(formatMinorAmount(2550, currency, 2, locale));
    expect(text).toContain(expected);
    expect(text).toContain(currency);
  });

  it('les chiffres restent latins en arabe', () => {
    expect(intlLocale('ar')).toBe('ar-u-nu-latn');
    for (const currency of ['XOF', 'XAF', 'GHS']) {
      expect(formatMinorAmount(123456, currency, 0, 'ar')).not.toMatch(ARABIC_INDIC_DIGITS);
    }
  });
});

describe('dates et heures', () => {
  it.each([
    ['fr', '4 décembre 2026'],
    ['en', 'December 4, 2026'],
    ['es', '4 de diciembre de 2026'],
    ['pt', '4 de dezembro de 2026'],
    ['ar', '4 ديسمبر 2026'],
  ] as const)('date en toutes lettres en « %s », en temps universel', (locale, expected) => {
    // 23 h 30 UTC : la date reste le 4, quel que soit le fuseau de la machine.
    expect(plain(formatLongDate(new Date('2026-12-04T23:30:00Z'), locale))).toBe(expected);
  });

  it.each([
    ['fr', '15:00', '02:00'],
    ['es', '15:00', '02:00'],
    ['pt', '15:00', '02:00'],
    ['en', '3:00 PM', '2:00 AM'],
    ['ar', '3:00 م', '2:00 ص'],
  ] as const)('heure d’un service en « %s »', (locale, afternoon, night) => {
    expect(plain(formatServiceTime('15:00', locale))).toBe(afternoon);
    expect(plain(formatServiceTime('02:00:00', locale))).toBe(night);
  });

  it('une valeur inattendue est rendue telle quelle', () => {
    for (const value of ['', 'midi', '25:00', '12:75']) expect(formatServiceTime(value, 'fr')).toBe(value);
  });

  it('en arabe, chaque heure d’une plage est isolée ; ailleurs, le texte reste nu', () => {
    const arabic = formatHourRange('11:00', '15:00', 'ar');
    expect(arabic.start).toMatch(/^⁨.+⁩$/);
    expect(arabic.end).toMatch(/^⁨.+⁩$/);
    expect(formatHourRange('11:00', '15:00', 'fr')).toEqual({ start: '11:00', end: '15:00' });
    expect(Object.values(formatHourRange('11:00', '15:00', 'en')).join('')).not.toMatch(ISOLATES);
  });
});

describe('distances et âge d’une position', () => {
  it.each([
    ['fr', '250 m', '1,2 km'],
    ['en', '250 m', '1.2 km'],
    ['es', '250 m', '1,2 km'],
    ['pt', '250 m', '1,2 km'],
    ['ar', '250 مترًا', '1.2 كم'],
  ] as const)('distances en « %s »', (locale, meters, kilometers) => {
    expect(plain(formatDistance(250, locale))).toBe(meters);
    expect(plain(formatDistance(1234, locale))).toBe(kilometers);
  });

  it.each([
    ['fr', /il y a 5 minutes/],
    ['en', /5 minutes ago/],
    ['es', /hace 5 minutos/],
    ['pt', /há 5 minutos/],
    ['ar', /5 دقائق/],
  ] as const)('âge d’une position en « %s »', (locale, expected) => {
    expect(plain(formatAge(0, 5 * 60_000, locale))).toMatch(expected);
  });
});

describe('pluriels', () => {
  const catalogues = { fr, en, es, pt, ar };
  const count = (locale: Locale, value: number) =>
    createTranslator({ locale, messages: catalogues[locale] })('admin.geography.count', { count: value });

  it('l’arabe distingue zéro, un, deux, « quelques », « beaucoup » et le reste', () => {
    expect([0, 1, 2, 3, 11, 100].map((value) => count('ar', value))).toEqual([
      'لا توجد مناطق',
      'منطقة واحدة',
      'منطقتان',
      '3 مناطق',
      '11 منطقة',
      '100 منطقة',
    ]);
  });

  it.each([
    ['fr', 'Aucune zone', '1 zone', '2 zones'],
    ['en', 'No area', '1 area', '2 areas'],
    ['es', 'Ninguna zona', '1 zona', '2 zonas'],
    ['pt', 'Nenhuma zona', '1 zona', '2 zonas'],
  ] as const)('« %s » : aucun, un, plusieurs', (locale, none, one, two) => {
    expect([0, 1, 2].map((value) => count(locale, value))).toEqual([none, one, two]);
  });

  it('chaque langue sait écrire le message pour toutes les formes', () => {
    for (const locale of locales) {
      for (const value of [0, 1, 2, 3, 11, 100, 101, 1000]) {
        const text = count(locale, value);
        expect(text, `${locale} ${value}`).not.toMatch(/[{}#]|admin\./);
      }
    }
  });
});
