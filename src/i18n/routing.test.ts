import { hasLocale } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { defaultLocale, localeCookieName, localeLabels, locales } from './config';
import { routing } from './routing';

describe('routage des langues', () => {
  it('route les cinq langues avec le préfixe toujours présent', () => {
    expect([...routing.locales]).toEqual([...locales]);
    expect(routing.localePrefix).toBe('always');
  });

  it('a le français pour langue par défaut', () => {
    expect(routing.defaultLocale).toBe('fr');
    expect(routing.defaultLocale).toBe(defaultLocale);
  });

  it('mémorise le choix de langue dans un cookie de préférence sécurisé', () => {
    expect(routing.localeCookie).toMatchObject({ name: localeCookieName, sameSite: 'lax' });
    expect(routing.localeDetection).toBe(true);
  });

  it('ne reconnaît que les langues de la liste blanche (hasLocale)', () => {
    for (const locale of locales) expect(hasLocale(routing.locales, locale)).toBe(true);
    for (const value of ['xx', '', 'FR', 'fr-FR', '../fr', '//evil.com', 'fr/..', undefined]) {
      expect(hasLocale(routing.locales, value), String(value)).toBe(false);
    }
  });
});

describe('noms des langues', () => {
  it('donne à chaque langue son nom écrit dans sa propre langue', () => {
    expect(localeLabels).toEqual({
      fr: 'Français',
      en: 'English',
      es: 'Español',
      pt: 'Português',
      ar: 'العربية',
    });
  });
});
