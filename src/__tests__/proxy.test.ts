import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink } from '@/lib/security/logger';
import {
  SESSION_ACTIVITY_COOKIE,
  encodeActivity,
  startActivity,
  type SessionActivity,
} from '@/lib/security/session-activity';

// Valeurs d'essai : le proxy ne lit que les variables publiques.
vi.mock('@/lib/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com',
    NEXT_PUBLIC_SUPABASE_URL: 'https://abcdef.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique-000000000000',
  },
}));
vi.mock('../lib/env/client', () => ({
  clientEnv: {
    NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com',
    NEXT_PUBLIC_SUPABASE_URL: 'https://abcdef.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique-000000000000',
  },
}));

// Gestion des langues : double qui renvoie une réponse reconnaissable.
const handleLocale = vi.fn<(request: NextRequest) => NextResponse>(() =>
  NextResponse.redirect('https://www.nearesto.com/fr', 307),
);
vi.mock('next-intl/middleware', () => ({ default: () => handleLocale }));

// Client Supabase : getUser() et cookies simulés.
// Compte de l'essai : un identifiant UUID (le cookie d'activité signé en porte un).
const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
let user: { id: string } | null = { id: USER_ID };
let refreshed: Array<{ name: string; value: string }> = [];
const getUser = vi.fn(async () => ({
  data: { user },
  error: user ? null : { message: 'session invalide' },
}));
const signOut = vi.fn(async () => ({ error: null }));
const createServerClient = vi.fn(
  (
    _url: string,
    _key: string,
    options: {
      cookies: {
        setAll: (cookies: Array<{ name: string; value: string; options?: object }>) => void;
      };
    },
  ) => {
    if (refreshed.length > 0) options.cookies.setAll(refreshed);
    return { auth: { getUser, signOut } };
  },
);
vi.mock('@supabase/ssr', () => ({ createServerClient }));

const { default: proxy, config } = await import('../proxy');

const SITE = 'https://www.nearesto.com';
// Clé de signature du cookie d'activité : celle de l'environnement du processus, que le proxy lit à chaque requête.
const HMAC_KEY = 'essai-cle-hmac-000000000000000000000000';
process.env.SECURITY_HMAC_KEY = HMAC_KEY;
const SUPABASE_SESSION = 'sb-abcdef-auth-token=base64-eyJzZXNzaW9uIjoiZXNzYWkifQ';

/** Cookie d'activité d'une session de restaurateur ouverte à l'instant, modifiable pour vieillir la session. */
function activityCookie(overrides: Partial<SessionActivity> = {}): string {
  const activity = { ...startActivity(USER_ID, ['restaurateur'], Date.now()), ...overrides };
  return `${SESSION_ACTIVITY_COOKIE}=${encodeActivity(activity, HMAC_KEY)}`;
}

// Session valable : cookie de session Supabase ET cookie d'activité (politique d'expiration, phase 11).
const SESSION = `${SUPABASE_SESSION}; ${activityCookie()}`;

function request(path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`${SITE}${path}`, {
    method: init.method ?? 'GET',
    headers: init.headers ?? {},
  });
}

/** La réponse laisse passer la requête vers l'application (aucune réponse construite par le proxy). */
function passesThrough(response: NextResponse) {
  return response.headers.get('x-middleware-next') === '1';
}

beforeEach(() => {
  user = { id: USER_ID };
  refreshed = [];
  signOut.mockClear();
  handleLocale.mockClear();
  getUser.mockClear();
  createServerClient.mockClear();
  setLogSink(() => undefined);
});

describe('proxy : racine et langue', () => {
  it('délègue la racine « / » à la gestion des langues', async () => {
    const response = await proxy(request('/'));

    expect(handleLocale).toHaveBeenCalledOnce();
    expect(response.status).toBe(307);
  });

  it('ne touche jamais aux pages publiques de langue (elles restent sans cookie)', () => {
    expect(config.matcher).not.toContain('/fr');
    expect(config.matcher).toContain('/');
  });
});

describe('proxy : routes API, origine des requêtes modifiantes', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    '%s depuis une origine étrangère : 403 avec code générique',
    async (method) => {
      const response = await proxy(
        request('/api/restaurants', { method, headers: { origin: 'https://evil.example' } }),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: { code: 'INVALID_ORIGIN', errorId: expect.stringMatching(/^err_/) },
      });
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('content-security-policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
    },
  );

  it('POST depuis notre origine : passe', async () => {
    const response = await proxy(
      request('/api/restaurants', { method: 'POST', headers: { origin: SITE } }),
    );

    expect(passesThrough(response)).toBe(true);
  });

  it('POST sans Origin ni Sec-Fetch-Site : 403 ; avec same-origin : passe', async () => {
    expect((await proxy(request('/api/restaurants', { method: 'POST' }))).status).toBe(403);
    expect(
      passesThrough(
        await proxy(
          request('/api/restaurants', {
            method: 'POST',
            headers: { 'sec-fetch-site': 'same-origin' },
          }),
        ),
      ),
    ).toBe(true);
  });

  it('POST avec Origin « null » : 403', async () => {
    expect(
      (await proxy(request('/api/restaurants', { method: 'POST', headers: { origin: 'null' } })))
        .status,
    ).toBe(403);
  });

  it('les lectures (GET, HEAD) ne sont pas contrôlées', async () => {
    for (const method of ['GET', 'HEAD']) {
      expect(
        passesThrough(
          await proxy(
            request('/api/restaurants', { method, headers: { origin: 'https://evil.example' } }),
          ),
        ),
      ).toBe(true);
    }
  });

  it('pré-requête OPTIONS : refusée depuis une origine étrangère, ignorée sans Origin', async () => {
    expect(
      (
        await proxy(
          request('/api/restaurants', {
            method: 'OPTIONS',
            headers: { origin: 'https://evil.example' },
          }),
        )
      ).status,
    ).toBe(403);
    expect(passesThrough(await proxy(request('/api/restaurants', { method: 'OPTIONS' })))).toBe(
      true,
    );
  });

  it('webhooks et tâches planifiées (serveur à serveur) : exemptés du contrôle d’origine', async () => {
    for (const path of ['/api/webhooks/wave', '/api/cron/expire']) {
      const response = await proxy(
        request(path, { method: 'POST', headers: { origin: 'https://evil.example' } }),
      );
      expect(passesThrough(response), path).toBe(true);
    }
  });

  it('n’ajoute jamais d’en-tête CORS', async () => {
    const refused = await proxy(
      request('/api/restaurants', { method: 'POST', headers: { origin: 'https://evil.example' } }),
    );
    const accepted = await proxy(
      request('/api/restaurants', { method: 'POST', headers: { origin: SITE } }),
    );

    for (const response of [refused, accepted]) {
      expect(
        [...response.headers.keys()].filter((name) => name.startsWith('access-control-')),
      ).toEqual([]);
    }
  });
});

describe('proxy : espaces privés', () => {
  it('sans cookie de session : redirection légère vers la connexion, sans appel réseau', async () => {
    const response = await proxy(request('/fr/dashboard/restaurants'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      `${SITE}/fr/login?returnTo=%2Ffr%2Fdashboard%2Frestaurants`,
    );
    expect(createServerClient).not.toHaveBeenCalled();
    expect(getUser).not.toHaveBeenCalled();
  });

  it('conserve la langue de l’adresse demandée dans la redirection', async () => {
    const response = await proxy(request('/ar/admin'));

    expect(response.headers.get('location')).toBe(`${SITE}/ar/login?returnTo=%2Far%2Fadmin`);
  });

  it('ne recopie jamais les paramètres d’URL dans l’adresse de retour', async () => {
    const response = await proxy(request('/fr/dashboard?email=awa@exemple.sn&token=abc'));

    expect(response.headers.get('location')).not.toContain('awa');
    expect(response.headers.get('location')).not.toContain('token');
  });

  it('la redirection porte la CSP à nonce, les en-têtes de sécurité et interdit le cache', async () => {
    const response = await proxy(request('/fr/dashboard'));

    expect(response.headers.get('content-security-policy')).toMatch(
      /script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/,
    );
    expect(response.headers.get('strict-transport-security')).toContain('max-age=31536000');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('avec une session valide : laisse passer avec une CSP à nonce transmise au rendu', async () => {
    const response = await proxy(request('/fr/dashboard', { headers: { cookie: SESSION } }));

    expect(passesThrough(response)).toBe(true);
    expect(getUser).toHaveBeenCalledOnce();

    const csp = response.headers.get('content-security-policy') ?? '';
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toBeTruthy();
    // Next.js lit le nonce dans les en-têtes de la REQUÊTE transmise : mêmes valeurs que la réponse.
    expect(response.headers.get('x-middleware-request-x-nonce')).toBe(nonce);
    expect(response.headers.get('x-middleware-request-content-security-policy')).toBe(csp);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  });

  it('le nonce change à chaque requête', async () => {
    const nonceOf = async () =>
      /'nonce-([^']+)'/.exec(
        (await proxy(request('/fr/dashboard', { headers: { cookie: SESSION } }))).headers.get(
          'content-security-policy',
        ) ?? '',
      )?.[1];

    const nonces = new Set([await nonceOf(), await nonceOf(), await nonceOf()]);
    expect(nonces.size).toBe(3);
  });

  it('session expirée ou invalide (getUser échoue) : redirection vers la connexion', async () => {
    user = null;

    const response = await proxy(request('/fr/admin', { headers: { cookie: SESSION } }));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('/fr/login');
  });

  it('rafraîchit la session : les cookies renouvelés sont posés sur la réponse', async () => {
    refreshed = [{ name: 'sb-abcdef-auth-token', value: 'nouveau-jeton' }];

    const response = await proxy(request('/fr/dashboard', { headers: { cookie: SESSION } }));

    expect(response.cookies.get('sb-abcdef-auth-token')?.value).toBe('nouveau-jeton');
    expect(response.headers.get('x-middleware-request-cookie')).toContain('nouveau-jeton');
  });

  it('un cookie qui n’est pas celui de la session Supabase ne suffit pas', async () => {
    const response = await proxy(
      request('/fr/dashboard', { headers: { cookie: 'NEXT_LOCALE=fr; autre=1; sb-x-refresh=2' } }),
    );

    expect(response.status).toBe(307);
    expect(getUser).not.toHaveBeenCalled();
  });

  it('le proxy ne décide pas des droits : il authentifie seulement', async () => {
    // Un utilisateur connecté passe, quel que soit son rôle : la garde de la page refuse ensuite si besoin.
    const response = await proxy(request('/fr/admin', { headers: { cookie: SESSION } }));

    expect(passesThrough(response)).toBe(true);
  });
});
