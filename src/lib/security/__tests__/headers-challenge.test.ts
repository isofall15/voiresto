import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n/config';
import {
  CHALLENGE_PAGES_SOURCE,
  CHALLENGE_SEGMENT,
  PUBLIC_PAGES_SOURCE,
  TURNSTILE_ORIGIN,
  buildContentSecurityPolicy,
} from '../headers';

const base = { supabaseUrl: 'http://127.0.0.1:54421', siteUrl: 'https://www.nearesto.com' };

/** Valeur d'une directive (« script-src »...), ou nulle. */
function directive(policy: string, name: string): string | null {
  const found = policy
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `));
  return found ?? null;
}

describe('CSP de la page « mot de passe oublié » (défi Cloudflare Turnstile)', () => {
  it('autorise l’origine de Cloudflare pour les scripts et les cadres, et UNIQUEMENT ces deux directives', () => {
    const plain = buildContentSecurityPolicy(base);
    const challenge = buildContentSecurityPolicy({ ...base, challenge: true });

    expect(TURNSTILE_ORIGIN).toBe('https://challenges.cloudflare.com');
    expect(directive(challenge, 'script-src')).toContain(TURNSTILE_ORIGIN);
    expect(directive(challenge, 'frame-src')).toBe(`frame-src ${TURNSTILE_ORIGIN}`);

    // Toutes les autres directives sont identiques à celles des pages publiques ordinaires.
    const others = (policy: string) =>
      policy
        .split(';')
        .map((part) => part.trim())
        .filter((part) => !/^(script-src|frame-src) /.test(part));
    expect(others(challenge)).toEqual(others(plain));
    expect(challenge).not.toContain('unsafe-eval');
    expect(directive(challenge, 'connect-src')).not.toContain('cloudflare');
    expect(directive(challenge, 'default-src')).toBe("default-src 'self'");
  });

  it('les pages publiques ordinaires n’autorisent rien de Cloudflare (aucun cadre, aucun script externe)', () => {
    const plain = buildContentSecurityPolicy(base);

    expect(plain).not.toContain('cloudflare');
    expect(directive(plain, 'frame-src')).toBe("frame-src 'none'");
    expect(directive(plain, 'script-src')).toBe("script-src 'self' 'unsafe-inline'");
  });

  it('les espaces privés (avec nonce) n’autorisent pas non plus Cloudflare', () => {
    const privatePolicy = buildContentSecurityPolicy({ ...base, nonce: 'abc' });

    expect(privatePolicy).not.toContain('cloudflare');
    expect(directive(privatePolicy, 'frame-src')).toBe("frame-src 'none'");
  });

  it('la page du défi est exclue de la règle des pages publiques (jamais deux en-têtes CSP) et a sa propre règle', () => {
    const publicRule = new RegExp(`^${PUBLIC_PAGES_SOURCE}$`);

    for (const locale of locales) {
      expect(
        publicRule.test(`/${locale}/${CHALLENGE_SEGMENT}`),
        `/${locale}/${CHALLENGE_SEGMENT}`,
      ).toBe(false);
      expect(
        publicRule.test(`/${locale}/${CHALLENGE_SEGMENT}/`),
        `/${locale}/${CHALLENGE_SEGMENT}/`,
      ).toBe(false);
      // Les autres pages d'authentification restent des pages publiques ordinaires.
      for (const page of ['login', 'signup', 'verify-email', 'reset-password']) {
        expect(publicRule.test(`/${locale}/${page}`), `/${locale}/${page}`).toBe(true);
      }
    }
    expect(CHALLENGE_PAGES_SOURCE).toBe(`/:locale(${locales.join('|')})/forgot-password`);
  });

  it('la règle des pages publiques garde ses exclusions précédentes (API, fichiers de Next.js, espaces privés)', () => {
    const publicRule = new RegExp(`^${PUBLIC_PAGES_SOURCE}$`);

    expect(publicRule.test('/api/search')).toBe(false);
    expect(publicRule.test('/_next/static/chunk.js')).toBe(false);
    expect(publicRule.test('/fr/dashboard')).toBe(false);
    expect(publicRule.test('/fr/admin/users')).toBe(false);
    expect(publicRule.test('/fr')).toBe(true);
    expect(publicRule.test('/fr/restaurants/chez-awa')).toBe(true);
  });
});
