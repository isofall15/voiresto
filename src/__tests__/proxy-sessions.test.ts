import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink } from '@/lib/security/logger';
import {
  ACTIVITY_REFRESH_INTERVAL_MS,
  ADMIN_IDLE_SECONDS,
  SESSION_ACTIVITY_COOKIE,
  decodeActivity,
  encodeActivity,
  startActivity,
  type SessionActivity,
} from '@/lib/security/session-activity';

// Phase 11 : expiration des sessions des espaces privés, fenêtre glissante de l'activité, adresse de retour et pages de
// connexion et d'inscription du proxy. Les règles de la phase 9 (langue, routes API, espaces privés) sont dans proxy.test.ts.

// Valeurs d'essai : le proxy ne lit que les variables publiques.
const clientEnv = {
  NEXT_PUBLIC_SITE_URL: 'https://www.nearesto.com',
  NEXT_PUBLIC_SUPABASE_URL: 'https://abcdef.supabase.co',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'essai-cle-publique-000000000000',
};
vi.mock('@/lib/env/client', () => ({ clientEnv }));
vi.mock('../lib/env/client', () => ({ clientEnv }));

// Gestion des langues : double qui renvoie une réponse reconnaissable.
const handleLocale = vi.fn<(request: NextRequest) => NextResponse>(() =>
  NextResponse.redirect('https://www.nearesto.com/fr', 307),
);
vi.mock('next-intl/middleware', () => ({ default: () => handleLocale }));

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

// Clé de signature du cookie d'activité : celle de l'environnement du processus, que le proxy lit à chaque requête.
const HMAC_KEY = 'essai-cle-hmac-000000000000000000000000';
process.env.SECURITY_HMAC_KEY = HMAC_KEY;

const { default: proxy, config } = await import('../proxy');

const SITE = 'https://www.nearesto.com';
const SUPABASE_SESSION = 'sb-abcdef-auth-token=base64-eyJzZXNzaW9uIjoiZXNzYWkifQ';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function request(path: string, init: { headers?: Record<string, string> } = {}) {
  return new NextRequest(`${SITE}${path}`, { headers: init.headers ?? {} });
}

/** La réponse laisse passer la requête vers l'application (aucune réponse construite par le proxy). */
function passesThrough(response: NextResponse) {
  return response.headers.get('x-middleware-next') === '1';
}

/** Cookie d'activité d'une session de restaurateur ouverte à l'instant, modifiable pour vieillir la session. */
function activityCookie(overrides: Partial<SessionActivity> = {}): string {
  const activity = { ...startActivity(USER_ID, ['restaurateur'], Date.now()), ...overrides };
  return `${SESSION_ACTIVITY_COOKIE}=${encodeActivity(activity, HMAC_KEY)}`;
}

// Session valable : cookie de session Supabase ET cookie d'activité.
const SESSION = `${SUPABASE_SESSION}; ${activityCookie()}`;

/** Cookie d'une session ouverte il y a `startedAgo` ms, dont la dernière activité date de `idleFor` ms. */
function cookieAged(
  idleFor: number,
  startedAgo = idleFor,
  overrides: Partial<SessionActivity> = {},
): string {
  const now = Date.now();
  const aged = { startedAt: now - startedAgo, lastActivity: now - idleFor, ...overrides };
  return `${SUPABASE_SESSION}; ${activityCookie(aged)}`;
}

beforeEach(() => {
  user = { id: USER_ID };
  refreshed = [];
  handleLocale.mockClear();
  getUser.mockClear();
  signOut.mockClear();
  createServerClient.mockClear();
  process.env.SECURITY_HMAC_KEY = HMAC_KEY;
  delete process.env.SESSION_MAX_AGE_DAYS;
  setLogSink(() => undefined);
});

describe('proxy : expiration des sessions des espaces privés', () => {
  it('inactivité de plus de 7 jours : retour à la connexion avec « session expirée », session révoquée, cookies retirés', async () => {
    const response = await proxy(
      request('/fr/dashboard/restaurants', { headers: { cookie: cookieAged(8 * DAY) } }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      `${SITE}/fr/login?returnTo=%2Ffr%2Fdashboard%2Frestaurants&reason=expired`,
    );
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(response.cookies.get('sb-abcdef-auth-token')?.value).toBe('');
    expect(response.cookies.get(SESSION_ACTIVITY_COOKIE)?.value).toBe('');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('content-security-policy')).toMatch(/'nonce-/);
  });

  it('inactivité de moins de 7 jours : la requête passe', async () => {
    const response = await proxy(
      request('/fr/dashboard', { headers: { cookie: cookieAged(6 * DAY) } }),
    );

    expect(passesThrough(response)).toBe(true);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('limite d’inactivité d’un administrateur (30 minutes, inscrite dans le cookie à la connexion)', async () => {
    const admin = { idleLimitSeconds: ADMIN_IDLE_SECONDS };

    const active = await proxy(
      request('/fr/admin', { headers: { cookie: cookieAged(29 * MINUTE, 29 * MINUTE, admin) } }),
    );
    const idle = await proxy(
      request('/fr/admin', { headers: { cookie: cookieAged(31 * MINUTE, 31 * MINUTE, admin) } }),
    );

    expect(passesThrough(active)).toBe(true);
    expect(idle.status).toBe(307);
    expect(idle.headers.get('location')).toContain('reason=expired');
  });

  it('sans cookie d’activité (session que l’application n’a pas ouverte) : refusée', async () => {
    const response = await proxy(
      request('/fr/dashboard', { headers: { cookie: SUPABASE_SESSION } }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('reason=expired');
  });

  it('cookie d’activité signé avec une autre clé : refusé', async () => {
    const other = encodeActivity(
      startActivity(USER_ID, ['restaurateur'], Date.now()),
      'une-autre-cle-de-signature-000000000000',
    );

    const response = await proxy(
      request('/fr/dashboard', {
        headers: { cookie: `${SUPABASE_SESSION}; ${SESSION_ACTIVITY_COOKIE}=${other}` },
      }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('reason=expired');
  });

  it('cookie d’activité d’un autre compte : refusé', async () => {
    const other = activityCookie({ userId: '7c2a9e10-5b3d-4f6a-9c8e-1d2f3a4b5c6d' });

    const response = await proxy(
      request('/fr/dashboard', { headers: { cookie: `${SUPABASE_SESSION}; ${other}` } }),
    );

    expect(response.status).toBe(307);
  });

  it('durée absolue maximale : 30 jours par défaut, configurable (SESSION_MAX_AGE_DAYS)', async () => {
    // Session active à l'instant mais ouverte il y a 31 jours.
    const old = cookieAged(MINUTE, 31 * DAY, { idleLimitSeconds: 365 * 24 * 3600 });
    expect((await proxy(request('/fr/dashboard', { headers: { cookie: old } }))).status).toBe(307);

    process.env.SESSION_MAX_AGE_DAYS = '60';
    expect(passesThrough(await proxy(request('/fr/dashboard', { headers: { cookie: old } })))).toBe(
      true,
    );

    process.env.SESSION_MAX_AGE_DAYS = '3';
    const recent = cookieAged(MINUTE, 4 * DAY);
    expect((await proxy(request('/fr/dashboard', { headers: { cookie: recent } }))).status).toBe(
      307,
    );
  });

  it('sans clé de signature dans l’environnement, aucun cookie d’activité n’est valable (refus par défaut)', async () => {
    delete process.env.SECURITY_HMAC_KEY;

    const response = await proxy(request('/fr/dashboard', { headers: { cookie: SESSION } }));

    expect(response.status).toBe(307);
  });

  it('un échec de la révocation côté service n’empêche pas la redirection', async () => {
    signOut.mockRejectedValueOnce(new Error('service injoignable'));

    const response = await proxy(
      request('/fr/dashboard', { headers: { cookie: cookieAged(8 * DAY) } }),
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toContain('reason=expired');
  });
});

describe('proxy : fenêtre glissante de l’activité', () => {
  it('renouvelle le cookie d’activité quand la dernière écriture date d’au moins une minute', async () => {
    const before = Date.now();
    const response = await proxy(
      request('/fr/dashboard', {
        headers: { cookie: cookieAged(ACTIVITY_REFRESH_INTERVAL_MS + 1000, 2 * MINUTE) },
      }),
    );

    expect(passesThrough(response)).toBe(true);
    const written = response.cookies.get(SESSION_ACTIVITY_COOKIE);
    const renewed = decodeActivity(written?.value, HMAC_KEY);
    expect(renewed?.lastActivity).toBeGreaterThanOrEqual(before);
    // Début de session, compte et limite d'inactivité ne changent jamais.
    expect(renewed).toMatchObject({ userId: USER_ID, idleLimitSeconds: 7 * 24 * 60 * 60 });
    expect(renewed?.startedAt).toBeLessThan(before - MINUTE);
    expect(written).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', secure: true });
    expect(written?.maxAge).toBe(30 * 24 * 60 * 60);
  });

  it('n’écrit rien pendant la minute qui suit la dernière écriture', async () => {
    const response = await proxy(
      request('/fr/dashboard', { headers: { cookie: cookieAged(30_000, 30_000) } }),
    );

    expect(passesThrough(response)).toBe(true);
    expect(response.cookies.get(SESSION_ACTIVITY_COOKIE)).toBeUndefined();
  });

  it('ne transmet PAS le cookie renouvelé au rendu : la garde de la page voit l’activité d’AVANT la requête', async () => {
    const original = cookieAged(10 * MINUTE, 10 * MINUTE);

    const response = await proxy(request('/fr/dashboard', { headers: { cookie: original } }));

    const renewed = response.cookies.get(SESSION_ACTIVITY_COOKIE)?.value ?? '';
    const forwarded = response.headers.get('x-middleware-request-cookie') ?? '';
    expect(renewed).not.toBe('');
    expect(forwarded).not.toContain(renewed);
    expect(forwarded).toBe(original);
  });
});

describe('proxy : adresse de retour et chemin transmis aux gardes', () => {
  it('le chemin demandé est transmis au rendu, et remplace toute valeur envoyée par le navigateur', async () => {
    const response = await proxy(
      request('/fr/dashboard/restaurants', {
        headers: { cookie: SESSION, 'x-nearesto-pathname': '/fr/admin' },
      }),
    );

    expect(response.headers.get('x-middleware-request-x-nearesto-pathname')).toBe(
      '/fr/dashboard/restaurants',
    );
  });

  it('une destination qui n’est pas sur la liste blanche n’est pas mise dans returnTo', async () => {
    const response = await proxy(request('/fr/dashboard/a%20b'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`${SITE}/fr/login`);
  });

  it('sans session, aucun motif « expirée » : simple redirection vers la connexion', async () => {
    const response = await proxy(request('/en/admin/utilisateurs'));

    expect(response.headers.get('location')).toBe(
      `${SITE}/en/login?returnTo=%2Fen%2Fadmin%2Futilisateurs`,
    );
  });
});

describe('proxy : pages de connexion et d’inscription', () => {
  it.each(['/fr/login', '/en/signup', '/ar/login', '/pt/signup'])(
    '%s sans cookie de session : la page statique passe, sans appel réseau ni cookie',
    async (path) => {
      const response = await proxy(request(path));

      expect(passesThrough(response)).toBe(true);
      expect(createServerClient).not.toHaveBeenCalled();
      expect(getUser).not.toHaveBeenCalled();
      expect(response.headers.get('set-cookie')).toBeNull();
    },
  );

  it('un cookie qui n’est pas celui de la session Supabase ne déclenche aucun appel réseau', async () => {
    const response = await proxy(
      request('/fr/login', { headers: { cookie: 'NEXT_LOCALE=fr; autre=1' } }),
    );

    expect(passesThrough(response)).toBe(true);
    expect(getUser).not.toHaveBeenCalled();
  });

  it.each([
    ['/fr/login', '/fr/dashboard'],
    ['/fr/signup', '/fr/dashboard'],
    ['/ar/login', '/ar/dashboard'],
    ['/es/signup', '/es/dashboard'],
  ])('%s avec une session valable : redirection vers %s', async (path, target) => {
    const response = await proxy(request(path, { headers: { cookie: SESSION } }));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`${SITE}${target}`);
    expect(getUser).toHaveBeenCalledOnce();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('strict-transport-security')).toContain('max-age=31536000');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
  });

  it('session refusée par le service (jeton invalide) : la page s’affiche normalement', async () => {
    user = null;

    const response = await proxy(request('/fr/login', { headers: { cookie: SESSION } }));

    expect(passesThrough(response)).toBe(true);
  });

  it('session expirée selon la politique (inactivité, cookie d’activité absent) : la page de connexion s’affiche', async () => {
    const idle = await proxy(request('/fr/login', { headers: { cookie: cookieAged(8 * DAY) } }));
    const noActivity = await proxy(
      request('/fr/signup', { headers: { cookie: SUPABASE_SESSION } }),
    );

    expect(passesThrough(idle)).toBe(true);
    expect(passesThrough(noActivity)).toBe(true);
  });

  it('les cookies renouvelés par la bibliothèque atteignent le navigateur (redirection comme page affichée)', async () => {
    refreshed = [{ name: 'sb-abcdef-auth-token', value: 'jeton-tourne' }];

    const redirected = await proxy(request('/fr/login', { headers: { cookie: SESSION } }));
    user = null;
    const displayed = await proxy(request('/fr/login', { headers: { cookie: SESSION } }));

    expect(redirected.cookies.get('sb-abcdef-auth-token')?.value).toBe('jeton-tourne');
    expect(displayed.cookies.get('sb-abcdef-auth-token')?.value).toBe('jeton-tourne');
  });

  it('reason=expired (la garde d’une page privée a refusé la session) : PAS de redirection vers le tableau de bord, la session est fermée', async () => {
    // Sans cette règle : /login redirige vers /dashboard, dont la garde renvoie vers /login : boucle de redirections.
    const response = await proxy(request('/fr/login?reason=expired', { headers: { cookie: SESSION } }));

    expect(passesThrough(response)).toBe(true);
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(response.cookies.get('sb-abcdef-auth-token')?.value).toBe('');
    expect(response.cookies.get(SESSION_ACTIVITY_COOKIE)?.value).toBe('');
  });

  it('reason=expired avec le retour demandé : même effet', async () => {
    const response = await proxy(
      request('/ar/login?returnTo=%2Far%2Fdashboard&reason=expired', { headers: { cookie: SESSION } }),
    );

    expect(passesThrough(response)).toBe(true);
    expect(response.cookies.get(SESSION_ACTIVITY_COOKIE)?.value).toBe('');
  });

  it('reason=expired sur une adresse venue d’un AUTRE site : ignoré (un lien piégé ne déconnecte personne)', async () => {
    const response = await proxy(
      request('/fr/login?reason=expired', {
        headers: { cookie: SESSION, 'sec-fetch-site': 'cross-site' },
      }),
    );

    expect(signOut).not.toHaveBeenCalled();
    // Session valable : le comportement ordinaire s'applique (redirection vers le tableau de bord).
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`${SITE}/fr/dashboard`);
  });

  it('reason=expired sans cookie de session : rien à fermer, aucun appel réseau', async () => {
    const response = await proxy(request('/fr/login?reason=expired'));

    expect(passesThrough(response)).toBe(true);
    expect(getUser).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('reason=expired avec une session déjà refusée par le service : la page s’affiche, rien de plus à fermer', async () => {
    user = null;

    const response = await proxy(request('/fr/login?reason=expired', { headers: { cookie: SESSION } }));

    expect(passesThrough(response)).toBe(true);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('un autre motif (valeur inconnue) n’a aucun effet : redirection ordinaire', async () => {
    const response = await proxy(request('/fr/login?reason=autre', { headers: { cookie: SESSION } }));

    expect(response.status).toBe(307);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('le matcher couvre la connexion et l’inscription de chaque langue, et pas les autres pages', () => {
    expect(config.matcher).toContain('/:locale(fr|en|es|pt|ar)/:segment(login|signup)');
    expect(config.matcher).not.toContain('/:locale(fr|en|es|pt|ar)/:path*');
  });

  it('les autres pages publiques ne passent jamais par le contrôle de session', async () => {
    for (const path of ['/fr/search', '/fr/verify-email', '/fr/login/extra', '/fr/signupx']) {
      await proxy(request(path, { headers: { cookie: SESSION } }));
    }

    expect(getUser).not.toHaveBeenCalled();
  });
});
