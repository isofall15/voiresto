import { describe, expect, it } from 'vitest';
import {
  availableLocales,
  defaultLocale,
  getDirection,
  isSupportedLocale,
  locales,
} from './config';

describe('configuration des langues', () => {
  it('prend en charge les cinq langues du cahier des charges', () => {
    expect([...locales]).toEqual(['fr', 'en', 'es', 'pt', 'ar']);
  });

  it('reconnaît une langue prise en charge et refuse toute autre valeur', () => {
    expect(isSupportedLocale('fr')).toBe(true);
    expect(isSupportedLocale('ar')).toBe(true);
    expect(isSupportedLocale('de')).toBe(false);
    expect(isSupportedLocale('')).toBe(false);
    expect(isSupportedLocale('FR')).toBe(false);
    expect(isSupportedLocale('../fr')).toBe(false);
  });

  it("n'écrit de droite à gauche que l'arabe", () => {
    expect(getDirection('ar')).toBe('rtl');
    for (const locale of locales.filter((value) => value !== 'ar')) {
      expect(getDirection(locale)).toBe('ltr');
    }
  });

  it('ne déclare disponible que des langues prises en charge, dont la langue par défaut', () => {
    for (const locale of availableLocales) {
      expect(isSupportedLocale(locale)).toBe(true);
    }
    expect(availableLocales).toContain(defaultLocale);
  });
});
