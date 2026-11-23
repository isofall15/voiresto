import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n/config';
import { distanceParts, formatDistance } from '../services/distance';

// Intl sépare le nombre et l'unité par une espace insécable (U+00A0) ou fine insécable (U+202F) selon la langue : on compare sans espaces.
const compact = (text: string) => text.replace(/[\s  ]/g, '');

describe('distanceParts : mètres sous un kilomètre, kilomètres au-delà', () => {
  it('arrondit les mètres à la dizaine, avec un minimum de 10 m', () => {
    expect(distanceParts(237)).toEqual({ unit: 'meter', value: 240 });
    expect(distanceParts(4)).toEqual({ unit: 'meter', value: 10 });
    expect(distanceParts(0)).toEqual({ unit: 'meter', value: 10 });
    expect(distanceParts(994)).toEqual({ unit: 'meter', value: 990 });
  });

  it('passe aux kilomètres à partir de 1 000 m (y compris quand l\'arrondi atteint 1 000 m)', () => {
    expect(distanceParts(1000)).toEqual({ unit: 'kilometer', value: 1 });
    expect(distanceParts(996)).toEqual({ unit: 'kilometer', value: 1 });
    expect(distanceParts(1234)).toEqual({ unit: 'kilometer', value: 1.2 });
  });

  it('une décimale sous 10 km, des kilomètres entiers ensuite', () => {
    expect(distanceParts(9949)).toEqual({ unit: 'kilometer', value: 9.9 });
    expect(distanceParts(15_400)).toEqual({ unit: 'kilometer', value: 15 });
    expect(distanceParts(2_700_000)).toEqual({ unit: 'kilometer', value: 2700 });
  });

  it('une valeur absurde (négative, non finie) vaut le minimum, jamais « NaN »', () => {
    expect(distanceParts(-50)).toEqual({ unit: 'meter', value: 10 });
    expect(distanceParts(Number.NaN)).toEqual({ unit: 'meter', value: 10 });
    expect(distanceParts(Number.POSITIVE_INFINITY)).toEqual({ unit: 'meter', value: 10 });
  });
});

describe('formatDistance : selon la langue', () => {
  it('français : virgule décimale', () => {
    expect(compact(formatDistance(240, 'fr'))).toBe('240m');
    expect(compact(formatDistance(1234, 'fr'))).toBe('1,2km');
    expect(compact(formatDistance(15_400, 'fr'))).toBe('15km');
  });

  it('anglais : point décimal', () => {
    expect(compact(formatDistance(240, 'en'))).toBe('240m');
    expect(compact(formatDistance(1234, 'en'))).toBe('1.2km');
  });

  it('espagnol et portugais : virgule décimale', () => {
    expect(compact(formatDistance(1234, 'es'))).toBe('1,2km');
    expect(compact(formatDistance(1234, 'pt'))).toBe('1,2km');
  });

  it('arabe : chiffres LATINS (0 à 9), jamais les chiffres arabes orientaux', () => {
    const text = formatDistance(240, 'ar');
    expect(text).toMatch(/240/);
    expect(text).not.toMatch(/[٠-٩]/);
    expect(formatDistance(1234, 'ar')).not.toMatch(/[٠-٩]/);
  });

  it('formate sans erreur dans les cinq langues', () => {
    for (const locale of locales) {
      expect(formatDistance(250, locale)).not.toBe('');
      expect(formatDistance(5000, locale)).not.toBe('');
    }
  });
});
