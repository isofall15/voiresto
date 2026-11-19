// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { localeCookieName } from './config';
import { rememberLocale } from './locale-cookie';

function clearCookies() {
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0]?.trim();
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`;
  }
}

afterEach(clearCookies);

describe('rememberLocale', () => {
  it('mémorise une langue de la liste blanche dans le cookie de préférence', () => {
    rememberLocale('pt');

    expect(document.cookie).toContain(`${localeCookieName}=pt`);
  });

  it('remplace le choix précédent', () => {
    rememberLocale('es');
    rememberLocale('ar');

    expect(document.cookie).toContain(`${localeCookieName}=ar`);
    expect(document.cookie).not.toContain(`${localeCookieName}=es`);
  });

  it('ignore toute valeur hors liste blanche', () => {
    for (const value of ['xx', '', 'FR', '//evil.com', 'fr; Path=/; admin=1', '../fr']) {
      rememberLocale(value);
    }

    expect(document.cookie).toBe('');
  });
});
