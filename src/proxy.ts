import { createServerClient } from '@supabase/ssr';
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
  isPrivatePath,
} from './lib/security/headers';
import { logger } from './lib/security/logger';

/**
 * Proxy (« middleware » avant Next.js 16) : COMPOSE trois responsabilités LÉGÈRES, sans jamais remplacer les gardes
 * serveur (src/lib/security/guards.ts), qui restent appelées dans chaque page privée, action et route :
 *
 *  1. LANGUE : la racine « / » redirige vers la langue du visiteur (choix mémorisé, sinon navigateur, sinon français).
 *     Les pages /fr, /en... n'y passent pas : elles restent sans cookie, donc statiques et mises en cache ;
 *  2. ROUTES API : une requête qui MODIFIE l'état (POST, PUT, PATCH, DELETE) doit venir de notre origine (en-tête
 *     « Origin »), sauf les webhooks et tâches planifiées (serveur à serveur, authentifiés par signature ou secret) ;
 *  3. ESPACES PRIVÉS (/{langue}/dashboard, /{langue}/admin) : CSP à nonce propre à la requête, rafraîchissement de la
 *     session Supabase et redirection légère vers la connexion si aucune session n'existe. Le proxy ne décide PAS
 *     des droits : un utilisateur connecté mais sans droit est refusé par la garde de la page.
 */
const handleLocale = createMiddleware(routing);

/** Page de connexion (créée avec l'authentification) : cible de la redirection légère. */
const LOGIN_SEGMENT = 'login';

/** Cookie de session Supabase : « sb-<projet>-auth-token », éventuellement découpé en « .0 », « .1 »... */
const SESSION_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;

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

function redirectToLogin(request: NextRequest, csp: string): NextResponse {
  const locale = request.nextUrl.pathname.split('/')[1] ?? routing.defaultLocale;
  const url = new URL(`/${locale}/${LOGIN_SEGMENT}`, request.url);
  // Seul le CHEMIN est conservé, jamais les paramètres : l'adresse de retour reste relative et sans donnée.
  url.searchParams.set('next', request.nextUrl.pathname);
  const response = NextResponse.redirect(url, 307);
  applySecurityHeaders(response.headers, csp);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

async function guardPrivate(request: NextRequest): Promise<NextResponse> {
  const nonce = newNonce();
  const csp = cspFor(nonce);

  // Aucun cookie de session : redirection immédiate, sans appel réseau.
  if (!hasSessionCookie(request)) return redirectToLogin(request, csp);

  // Le nonce et la CSP sont transmis au rendu (Next.js en lit le nonce) : en-têtes de la REQUÊTE transmise.
  const forwarded = new Headers(request.headers);
  forwarded.set('x-nonce', nonce);
  forwarded.set('Content-Security-Policy', csp);

  let response = NextResponse.next({ request: { headers: forwarded } });
  const supabase = createServerClient(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookieOptions: { sameSite: 'lax', secure: request.nextUrl.protocol === 'https:' },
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

  applySecurityHeaders(response.headers, csp);
  // Page propre à l'utilisateur : jamais de cache partagé.
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export default async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith('/api/')) return guardApi(request);
  if (isPrivatePath(pathname)) return guardPrivate(request);
  return handleLocale(request);
}

// Les valeurs de « matcher » doivent être des constantes littérales (analyse statique par Next.js) : un test vérifie
// qu'elles restent cohérentes avec la liste des langues et des espaces privés (src/lib/security/headers.ts).
export const config = {
  matcher: ['/', '/api/:path*', '/:locale(fr|en|es|pt|ar)/:segment(dashboard|admin)/:path*'],
};
