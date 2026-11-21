import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n/config';
import {
  API_CONTENT_SECURITY_POLICY,
  AUTH_PAGE_SEGMENTS,
  BASE_SECURITY_HEADERS,
  PATHNAME_HEADER,
  PRIVATE_SEGMENTS,
  PUBLIC_PAGES_SOURCE,
  applySecurityHeaders,
  buildContentSecurityPolicy,
  isAuthPagePath,
  isPrivatePath,
} from '../headers';

const options = {
  supabaseUrl: 'https://abcdef.supabase.co',
  siteUrl: 'https://www.nearesto.com',
};

/** Directive d'une politique, sans son nom : « script-src 'self' 'nonce-x' » → ["'self'", "'nonce-x'"]. */
function directive(policy: string, name: string): string[] | undefined {
  const entry = policy
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name} `) || part === name);
  return entry?.split(/\s+/).slice(1);
}

describe('buildContentSecurityPolicy : pages publiques (sans nonce)', () => {
  const policy = buildContentSecurityPolicy(options);

  it('verrouille les directives de base', () => {
    expect(directive(policy, 'default-src')).toEqual(["'self'"]);
    expect(directive(policy, 'object-src')).toEqual(["'none'"]);
    expect(directive(policy, 'base-uri')).toEqual(["'self'"]);
    expect(directive(policy, 'form-action')).toEqual(["'self'"]);
    expect(directive(policy, 'frame-ancestors')).toEqual(["'none'"]);
    expect(directive(policy, 'frame-src')).toEqual(["'none'"]);
  });

  it('n’autorise jamais unsafe-eval, nulle part', () => {
    expect(policy).not.toContain('unsafe-eval');
  });

  it('autorise les scripts en ligne SANS nonce, pour rester compatible avec le rendu statique et l’ISR', () => {
    expect(directive(policy, 'script-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy).not.toContain('nonce-');
    expect(policy).not.toContain('strict-dynamic');
  });

  it('limite images et connexions à notre origine et à celle de Supabase', () => {
    expect(directive(policy, 'img-src')).toEqual([
      "'self'",
      'data:',
      'blob:',
      'https://abcdef.supabase.co',
    ]);
    expect(directive(policy, 'connect-src')).toEqual([
      "'self'",
      'https://abcdef.supabase.co',
      'wss://abcdef.supabase.co',
    ]);
  });

  it('ne contient aucun joker ni aucune origine étrangère', () => {
    expect(policy).not.toMatch(/(^|\s)\*(\s|;|$)/);
    expect(policy).not.toContain('http://*');
    expect(policy.match(/https?:\/\/[^\s;]+/g)).toEqual([
      'https://abcdef.supabase.co',
      'https://abcdef.supabase.co',
    ]);
  });

  it('demande la mise à niveau HTTPS seulement pour un site en HTTPS', () => {
    expect(policy).toContain('upgrade-insecure-requests');
    const local = buildContentSecurityPolicy({
      supabaseUrl: 'http://127.0.0.1:54421',
      siteUrl: 'http://localhost:3000',
    });
    expect(local).not.toContain('upgrade-insecure-requests');
    expect(directive(local, 'connect-src')).toEqual([
      "'self'",
      'http://127.0.0.1:54421',
      'ws://127.0.0.1:54421',
    ]);
  });

  it('reste valable si l’adresse de Supabase est invalide', () => {
    const degraded = buildContentSecurityPolicy({ supabaseUrl: '', siteUrl: '' });

    expect(directive(degraded, 'connect-src')).toEqual(["'self'"]);
    expect(directive(degraded, 'img-src')).toEqual(["'self'", 'data:', 'blob:']);
  });
});

describe('buildContentSecurityPolicy : espaces privés (avec nonce)', () => {
  const policy = buildContentSecurityPolicy({ ...options, nonce: 'abc123==' });

  it('exige le nonce pour les scripts et supprime unsafe-inline des scripts et des styles', () => {
    expect(directive(policy, 'script-src')).toEqual([
      "'self'",
      "'nonce-abc123=='",
      "'strict-dynamic'",
    ]);
    expect(directive(policy, 'style-src')).toEqual(["'self'", "'nonce-abc123=='"]);
    expect(directive(policy, 'script-src')).not.toContain("'unsafe-inline'");
    expect(directive(policy, 'style-src')).not.toContain("'unsafe-inline'");
  });

  it('autorise seulement les attributs style="…" en ligne, que React produit', () => {
    expect(directive(policy, 'style-src-attr')).toEqual(["'unsafe-inline'"]);
  });

  it('garde les mêmes directives de base et ne contient jamais unsafe-eval', () => {
    expect(policy).not.toContain('unsafe-eval');
    expect(directive(policy, 'default-src')).toEqual(["'self'"]);
    expect(directive(policy, 'frame-ancestors')).toEqual(["'none'"]);
    expect(directive(policy, 'object-src')).toEqual(["'none'"]);
  });
});

describe('en-têtes de sécurité communs', () => {
  const byKey = Object.fromEntries(
    BASE_SECURITY_HEADERS.map((header) => [header.key, header.value]),
  );

  it('contient HSTS, nosniff, Referrer-Policy, Permissions-Policy et l’anti-encadrement', () => {
    expect(byKey['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains');
    expect(byKey['X-Content-Type-Options']).toBe('nosniff');
    expect(byKey['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(byKey['X-Frame-Options']).toBe('DENY');
    expect(byKey['Cross-Origin-Opener-Policy']).toBe('same-origin');
  });

  it('limite la géolocalisation à notre origine et coupe caméra, micro et paiement', () => {
    const policy = byKey['Permissions-Policy'] ?? '';

    expect(policy).toContain('geolocation=(self)');
    expect(policy).not.toContain('geolocation=*');
    for (const feature of ['camera', 'microphone', 'payment'])
      expect(policy).toContain(`${feature}=()`);
  });

  it('applySecurityHeaders pose tous les en-têtes et la CSP donnée', () => {
    const headers = new Headers();
    applySecurityHeaders(headers, "default-src 'self'");

    expect(headers.get('Content-Security-Policy')).toBe("default-src 'self'");
    for (const { key, value } of BASE_SECURITY_HEADERS) expect(headers.get(key)).toBe(value);
  });

  it('la CSP des routes API n’autorise aucune ressource', () => {
    expect(API_CONTENT_SECURITY_POLICY).toBe("default-src 'none'; frame-ancestors 'none'");
  });
});

describe('espaces privés : reconnaissance des chemins', () => {
  it.each(locales)('reconnaît /%s/dashboard et /%s/admin et leurs sous-chemins', (locale) => {
    for (const segment of PRIVATE_SEGMENTS) {
      expect(isPrivatePath(`/${locale}/${segment}`)).toBe(true);
      expect(isPrivatePath(`/${locale}/${segment}/restaurants/42`)).toBe(true);
    }
  });

  it.each([
    '/',
    '/fr',
    '/fr/search',
    '/fr/restaurants/chez-awa',
    '/fr/dashboardx',
    '/fr/administrator',
    '/dashboard',
    '/xx/dashboard',
    '/fr/search/dashboard',
    '/api/dashboard',
  ])('%s est public', (pathname) => {
    expect(isPrivatePath(pathname)).toBe(false);
  });

  it('la source de la CSP publique exclut les API, les fichiers de Next.js et les espaces privés', () => {
    const publicSource = new RegExp(`^${PUBLIC_PAGES_SOURCE}$`);

    for (const pathname of ['/fr', '/fr/search', '/en/restaurants/chez-awa', '/xx']) {
      expect(publicSource.test(pathname), pathname).toBe(true);
    }
    for (const pathname of [
      '/api/health',
      '/_next/static/a.js',
      '/fr/dashboard',
      '/ar/admin/utilisateurs',
    ]) {
      expect(publicSource.test(pathname), pathname).toBe(false);
    }
  });
});

describe('configuration : cohérence avec next.config.ts et le proxy', () => {
  it('next.config.ts applique les en-têtes communs, la CSP publique et la CSP des API', () => {
    // Analyse du texte : importer next.config.ts validerait l'environnement et pourrait arrêter le processus de test.
    // Les en-têtes réellement servis sont vérifiés de bout en bout par tests/e2e/security-headers.spec.ts.
    const config = readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8');

    expect(config).toContain("source: '/:path*', headers: [...BASE_SECURITY_HEADERS]");
    expect(config).toContain('source: PUBLIC_PAGES_SOURCE');
    expect(config).toContain("source: '/api/:path*'");
    expect(config).toContain('API_CONTENT_SECURITY_POLICY');
    expect(config).toContain('buildContentSecurityPolicy({');
    expect(config).not.toContain('unsafe-eval');
  });

  it('le matcher du proxy (littéral) correspond aux langues et aux espaces privés', () => {
    const proxySource = readFileSync(join(process.cwd(), 'src', 'proxy.ts'), 'utf8');
    const matcher = /matcher:\s*\[([^\]]+)\]/.exec(proxySource)?.[1] ?? '';

    expect(matcher).toContain(`:locale(${locales.join('|')})`);
    expect(matcher).toContain(`:segment(${PRIVATE_SEGMENTS.join('|')})`);
    expect(matcher).toContain("'/api/:path*'");
    expect(matcher).toContain("'/'");
  });

  it('le matcher du proxy couvre aussi les pages de connexion et d’inscription de chaque langue (phase 11)', () => {
    const proxySource = readFileSync(join(process.cwd(), 'src', 'proxy.ts'), 'utf8');
    const matcher = /matcher:\s*\[([^\]]+)\]/.exec(proxySource)?.[1] ?? '';

    expect(matcher).toContain(`:segment(${AUTH_PAGE_SEGMENTS.join('|')})`);
  });
});

describe('isAuthPagePath : pages de connexion et d’inscription', () => {
  it('reconnaît la connexion et l’inscription de chaque langue', () => {
    for (const locale of locales) {
      for (const segment of AUTH_PAGE_SEGMENTS) {
        expect(isAuthPagePath(`/${locale}/${segment}`), `/${locale}/${segment}`).toBe(true);
      }
    }
    expect(isAuthPagePath('/fr/login/')).toBe(true);
  });

  it.each([
    '/',
    '/fr',
    '/fr/verify-email',
    '/fr/dashboard',
    '/fr/search',
    '/fr/login/extra',
    '/fr/loginx',
    '/fr/signup/step-2',
    '/xx/login',
    '/login',
    '/api/login',
    '//fr/login',
  ])('%s n’est pas une page d’authentification statique', (path) => {
    expect(isAuthPagePath(path)).toBe(false);
  });

  it('les pages privées et les pages d’authentification ne se recouvrent jamais', () => {
    for (const locale of locales) {
      for (const segment of AUTH_PAGE_SEGMENTS) {
        expect(isPrivatePath(`/${locale}/${segment}`)).toBe(false);
      }
      for (const segment of PRIVATE_SEGMENTS) {
        expect(isAuthPagePath(`/${locale}/${segment}`)).toBe(false);
      }
    }
  });

  it('les pages d’authentification gardent la CSP des pages publiques (sans nonce : elles restent statiques)', () => {
    expect(new RegExp(PUBLIC_PAGES_SOURCE).test('/fr/login')).toBe(true);
    expect(new RegExp(PUBLIC_PAGES_SOURCE).test('/fr/signup')).toBe(true);
  });
});

describe('PATHNAME_HEADER : chemin transmis par le proxy aux gardes', () => {
  it('est un en-tête propre à l’application', () => {
    expect(PATHNAME_HEADER).toBe('x-nearesto-pathname');
  });
});
