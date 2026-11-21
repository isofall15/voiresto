import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { clientEnv } from './lib/env/client';
import { routing } from './i18n/routing';
import { checkOrigin, isMutatingMethod, isServerToServerPath } from './lib/security/csrf';
import { HTTP_STATUS, newErrorId } from './lib/security/errors';
import {
  API_CONTENT_SECURITY_POLICY,
  applySecurityHeaders,
  buildContentSecurityPolicy,
  isAuthPagePath,
  isPrivatePath,
  PATHNAME_HEADER,
} from './lib/security/headers';
import { logger } from './lib/security/logger';
import { isAllowedReturnTo } from './lib/security/return-to';
import {
  decodeActivity,
  encodeActivity,
  evaluateSession,
  SESSION_ACTIVITY_COOKIE,
  sessionMaxAgeSeconds,
  shouldRefreshActivity,
  touchActivity,
} from './lib/security/session-activity';

/**
 * Proxy (« middleware » avant Next.js 16) : COMPOSE quatre responsabilités LÉGÈRES, sans jamais remplacer les gardes
 * serveur (src/lib/security/guards.ts), qui restent appelées dans chaque page privée, action et route :
 *
 *  1. LANGUE : la racine « / » redirige vers la langue du visiteur (choix mémorisé, sinon navigateur, sinon français).
 *     Les pages /fr, /en... n'y passent pas : elles restent sans cookie, donc statiques et mises en cache ;
 *  2. ROUTES API : une requête qui MODIFIE l'état (POST, PUT, PATCH, DELETE) doit venir de notre origine (en-tête
 *     « Origin »), sauf les webhooks et tâches planifiées (serveur à serveur, authentifiés par signature ou secret) ;
 *  3. ESPACES PRIVÉS (/{langue}/dashboard, /{langue}/admin) : CSP à nonce propre à la requête, rafraîchissement de la
 *     session Supabase, politique d'expiration des sessions (session-activity.ts) et redirection vers la connexion, avec
 *     l'adresse de retour (`returnTo`), si aucune session valable n'existe. Le proxy ne décide PAS des droits : un utilisateur
 *     connecté mais sans droit est refusé par la garde de la page ;
 *  4. PAGES DE CONNEXION ET D'INSCRIPTION (/{langue}/login, /{langue}/signup) : un visiteur qui a un cookie de session valable
 *     est redirigé vers son tableau de bord. Un visiteur ANONYME n'y est pas touché (aucun cookie, aucun appel réseau) : les
 *     pages restent statiques et mises en cache.
 */
const handleLocale = createMiddleware(routing);

/** Page de connexion : cible de la redirection vers la connexion. */
const LOGIN_SEGMENT = 'login';
/** Paramètres de l'adresse de la page de connexion. */
const RETURN_TO_PARAM = 'returnTo';
const REASON_PARAM = 'reason';

/** Cookie de session Supabase : « sb-<projet>-auth-token », éventuellement découpé en « .0 », « .1 »... */
const SESSION_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;

type CookieToSet = { name: string; value: string; options: CookieOptions };

function newNonce(): string {
  return btoa(crypto.randomUUID());
}

function cspFor(nonce?: string): string {
  return buildContentSecurityPolicy({
    ...(nonce ? { nonce } : {}),
    supabaseUrl: clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    siteUrl: clientEnv.NEXT_PUBLIC_SITE_URL,
  });
}

/** Réponse JSON d'erreur générique du proxy : code traduisible et identifiant de corrélation, jamais de détail. */
function rejectApi(request: NextRequest, reason: string): NextResponse {
  const errorId = newErrorId();
  logger.warn('api_origin_rejected', {
    method: request.method,
    path: request.nextUrl.pathname,
    errorId,
    reason,
  });
  const response = NextResponse.json(
    { error: { code: 'INVALID_ORIGIN', errorId } },
    { status: HTTP_STATUS.INVALID_ORIGIN, headers: { 'Cache-Control': 'no-store' } },
  );
  applySecurityHeaders(response.headers, API_CONTENT_SECURITY_POLICY);
  return response;
}

function guardApi(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  if (isServerToServerPath(pathname)) return NextResponse.next();

  const origin = request.headers.get('origin');
  // Une pré-requête (OPTIONS) venue d'une autre origine est refusée ; sans « Origin », elle ne vient pas d'un autre site.
  const mustCheck =
    isMutatingMethod(request.method) || (request.method === 'OPTIONS' && origin !== null);
  if (!mustCheck) return NextResponse.next();

  const result = checkOrigin({
    origin,
    fetchSite: request.headers.get('sec-fetch-site'),
    requestOrigin: request.nextUrl.origin,
    siteUrl: clientEnv.NEXT_PUBLIC_SITE_URL,
  });
  return result.ok ? NextResponse.next() : rejectApi(request, result.reason);
}

function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => SESSION_COOKIE.test(cookie.name));
}

/**
 * Clé de signature des cookies et durée absolue des sessions : lues dans l'environnement du processus (validées au démarrage
 * par next.config.ts). Sans clé, aucun cookie d'activité n'est valable : le proxy refuse par défaut.
 */
function hmacKey(): string {
  return process.env.SECURITY_HMAC_KEY ?? '';
}

function maxAgeSeconds(): number {
  return sessionMaxAgeSeconds(process.env.SESSION_MAX_AGE_DAYS);
}

function isHttps(request: NextRequest): boolean {
  return request.nextUrl.protocol === 'https:';
}

function localeOf(request: NextRequest): string {
  return request.nextUrl.pathname.split('/')[1] ?? routing.defaultLocale;
}

/** Retire de la réponse tous les cookies de session : ceux de Supabase présents dans la requête et le suivi d'activité. */
function clearSessionCookies(request: NextRequest, response: NextResponse): void {
  for (const { name } of request.cookies.getAll()) {
    if (SESSION_COOKIE.test(name)) response.cookies.delete(name);
  }
  response.cookies.delete(SESSION_ACTIVITY_COOKIE);
}

/**
 * Redirection légère vers la connexion de la langue demandée. Seul le CHEMIN demandé est conservé (`returnTo`), jamais les
 * paramètres : l'adresse de retour reste relative et sans donnée ; elle n'est mise que si elle figure sur la liste blanche
 * (`isAllowedReturnTo`). `reason=expired` dit à la page de connexion que la session a expiré.
 */
function redirectToLogin(
  request: NextRequest,
  csp: string,
  options: { expired?: boolean } = {},
): NextResponse {
  const url = new URL(`/${localeOf(request)}/${LOGIN_SEGMENT}`, request.url);
  if (isAllowedReturnTo(request.nextUrl.pathname)) {
    url.searchParams.set(RETURN_TO_PARAM, request.nextUrl.pathname);
  }
  if (options.expired) url.searchParams.set(REASON_PARAM, 'expired');
  const response = NextResponse.redirect(url, 307);
  applySecurityHeaders(response.headers, csp);
  response.headers.set('Cache-Control', 'private, no-store');
  if (options.expired) clearSessionCookies(request, response);
  return response;
}

async function guardPrivate(request: NextRequest): Promise<NextResponse> {
  const nonce = newNonce();
  const csp = cspFor(nonce);

  // Aucun cookie de session : redirection immédiate, sans appel réseau.
  if (!hasSessionCookie(request)) return redirectToLogin(request, csp);

  // Le nonce et la CSP sont transmis au rendu (Next.js en lit le nonce) : en-têtes de la REQUÊTE transmise. Le chemin demandé
  // l'est aussi (adresse de retour des gardes) ; `set` remplace toute valeur envoyée par le navigateur.
  const forwarded = new Headers(request.headers);
  forwarded.set('x-nonce', nonce);
  forwarded.set('Content-Security-Policy', csp);
  forwarded.set(PATHNAME_HEADER, request.nextUrl.pathname);

  let response = NextResponse.next({ request: { headers: forwarded } });
  const supabase = createServerClient(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      // Cookie de session « httpOnly » : posé par le serveur, jamais lisible par le JavaScript de la page (docs/security.md, §8).
      cookieOptions: { httpOnly: true, sameSite: 'lax', secure: isHttps(request) },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          forwarded.set('cookie', request.cookies.toString());
          response = NextResponse.next({ request: { headers: forwarded } });
          for (const { name, value, options } of cookiesToSet)
            response.cookies.set(name, value, options);
        },
      },
    },
  );

  // getUser() interroge le service d'authentification (jamais getSession() seul) et rafraîchit les cookies.
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return redirectToLogin(request, csp);

  // Politique d'expiration : la limite d'inactivité du compte est dans le cookie d'activité signé (7 jours ou 30 minutes selon
  // le rôle à la connexion) ; la garde de la page applique en plus celle des rôles ACTUELS.
  const now = Date.now();
  const activity = decodeActivity(request.cookies.get(SESSION_ACTIVITY_COOKIE)?.value, hmacKey(), now);
  const verdict = evaluateSession(activity, now, {
    userId: data.user.id,
    maxAgeSeconds: maxAgeSeconds(),
  });
  if (!verdict.valid) {
    // Session expirée : révoquée côté service (au mieux), cookies retirés, retour à la connexion avec le message « expirée ».
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return redirectToLogin(request, csp, { expired: true });
  }

  // Fenêtre glissante : la dernière activité est renouvelée (au plus une fois par minute) dans la RÉPONSE seulement. Elle n'est
  // pas transmise au rendu : la garde de la page doit voir l'activité d'AVANT cette requête pour détecter une longue inactivité.
  if (activity && shouldRefreshActivity(activity, now)) {
    response.cookies.set(SESSION_ACTIVITY_COOKIE, encodeActivity(touchActivity(activity, now), hmacKey()), {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps(request),
      path: '/',
      maxAge: maxAgeSeconds(),
    });
  }

  applySecurityHeaders(response.headers, csp);
  // Page propre à l'utilisateur : jamais de cache partagé, et aucune page privée ne réapparaît par le bouton « retour »
  // après une déconnexion.
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

/**
 * Pages de connexion et d'inscription : un visiteur qui a un cookie de session VALABLE (service d'authentification et
 * politique d'expiration) est redirigé vers son tableau de bord. Tout le reste passe : visiteur anonyme (sans appel réseau ni
 * cookie), session invalide ou expirée (la page de connexion s'affiche normalement), service injoignable.
 *
 * Exception : `reason=expired`. La garde d'une page privée vient de REFUSER la session de ce visiteur (cas que le proxy ne voit
 * pas : changement de rôle depuis la connexion, lecture refusée) et l'a renvoyé ici. Le rediriger vers son tableau de bord
 * ferait une BOUCLE de redirections ; on ferme au contraire la session : révoquée côté service (au mieux), cookies retirés.
 * Une adresse envoyée par un autre site (`Sec-Fetch-Site: cross-site`) n'a pas cet effet : un lien piégé ne déconnecte personne.
 */
async function guardAuthPage(request: NextRequest): Promise<NextResponse> {
  if (!hasSessionCookie(request)) return NextResponse.next();
  const refusedByGuard =
    request.nextUrl.searchParams.get(REASON_PARAM) === 'expired' &&
    request.headers.get('sec-fetch-site') !== 'cross-site';

  // Les cookies renouvelés par la bibliothèque (jeton de rafraîchissement tourné) doivent atteindre le navigateur : les perdre
  // le laisserait avec un jeton déjà utilisé, donc une session cassée.
  const refreshed: CookieToSet[] = [];
  const supabase = createServerClient(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: { httpOnly: true, sameSite: 'lax', secure: isHttps(request) },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          refreshed.push(...cookiesToSet);
        },
      },
    },
  );
  const withRefreshedCookies = (response: NextResponse): NextResponse => {
    for (const { name, value, options } of refreshed) response.cookies.set(name, value, options);
    return response;
  };

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return withRefreshedCookies(NextResponse.next());

  if (refusedByGuard) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    const response = NextResponse.next();
    clearSessionCookies(request, response);
    return response;
  }

  const now = Date.now();
  const verdict = evaluateSession(
    decodeActivity(request.cookies.get(SESSION_ACTIVITY_COOKIE)?.value, hmacKey(), now),
    now,
    { userId: data.user.id, maxAgeSeconds: maxAgeSeconds() },
  );
  if (!verdict.valid) return withRefreshedCookies(NextResponse.next());

  const response = NextResponse.redirect(
    new URL(`/${localeOf(request)}/dashboard`, request.url),
    307,
  );
  applySecurityHeaders(response.headers, cspFor());
  response.headers.set('Cache-Control', 'private, no-store');
  return withRefreshedCookies(response);
}

export default async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/api/')) return guardApi(request);
  if (isPrivatePath(pathname)) return guardPrivate(request);
  if (isAuthPagePath(pathname)) return guardAuthPage(request);
  return handleLocale(request);
}

// Les valeurs de « matcher » doivent être des constantes littérales (analyse statique par Next.js) : un test vérifie
// qu'elles restent cohérentes avec la liste des langues, des espaces privés et des pages d'authentification
// (src/lib/security/headers.ts).
export const config = {
  matcher: [
    '/',
    '/api/:path*',
    '/:locale(fr|en|es|pt|ar)/:segment(dashboard|admin)/:path*',
    '/:locale(fr|en|es|pt|ar)/:segment(login|signup)',
  ],
};
