import 'server-only';
import { cookies } from 'next/headers';
import { serverEnv } from '@/lib/env/server';
import type { AppRole } from './permissions';
import { getHmacKey } from './services';
import {
  decodeActivity,
  encodeActivity,
  SESSION_ACTIVITY_COOKIE,
  sessionMaxAgeSeconds,
  startActivity,
  type SessionActivity,
} from './session-activity';

/**
 * Cookie d'activité de la session (voir session-activity.ts pour la politique). Opérations sur les cookies de la requête
 * courante, côté serveur : lecture (gardes), ouverture (connexion, vérification de l'adresse e-mail) et suppression
 * (déconnexion). Le renouvellement à chaque requête privée est fait par le proxy (src/proxy.ts), seul endroit où un cookie
 * peut être écrit pendant le rendu d'une page.
 */

/** Durée absolue maximale d'une session, en secondes (variable SESSION_MAX_AGE_DAYS). */
export function currentSessionMaxAgeSeconds(): number {
  return sessionMaxAgeSeconds(serverEnv.SESSION_MAX_AGE_DAYS);
}

/** Activité de la session du navigateur courant, ou nulle (aucun cookie, falsifié ou illisible). */
export async function readSessionActivity(): Promise<SessionActivity | null> {
  const store = await cookies();
  return decodeActivity(store.get(SESSION_ACTIVITY_COOKIE)?.value, getHmacKey());
}

/**
 * Ouvre le suivi d'une session qui vient de s'ouvrir : cookie signé, httpOnly (jamais lisible par le JavaScript de la page),
 * `SameSite=Lax`, `Secure` hors local, qui disparaît à la fin de la durée absolue maximale. À appeler par TOUTE action qui
 * ouvre une session (connexion, vérification de l'adresse e-mail) : sans ce cookie, la garde refuse la session.
 */
export async function startSessionActivity(
  userId: string,
  roles: readonly AppRole[],
): Promise<SessionActivity> {
  const activity = startActivity(userId, roles, Date.now());
  const store = await cookies();
  store.set(SESSION_ACTIVITY_COOKIE, encodeActivity(activity, getHmacKey()), {
    httpOnly: true,
    sameSite: 'lax',
    secure: serverEnv.APP_ENV !== 'local',
    path: '/',
    maxAge: currentSessionMaxAgeSeconds(),
  });
  return activity;
}

/** Oublie le suivi de la session (déconnexion). */
export async function clearSessionActivity(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_ACTIVITY_COOKIE);
}

/** Cookie de session Supabase : « sb-<projet>-auth-token », éventuellement découpé en « .0 », « .1 »... */
const SUPABASE_SESSION_COOKIE = /^sb-.+-auth-token(?:\.\d+)?$/;

/**
 * Supprime les cookies de session de Supabase, quoi qu'ait répondu le service. La déconnexion demande d'abord au service de
 * révoquer le jeton ; si cet appel échoue (réseau), la bibliothèque laisse les cookies en place. Cette suppression
 * explicite garantit que le navigateur n'a plus de session après une déconnexion.
 */
export async function clearSupabaseSessionCookies(): Promise<void> {
  const store = await cookies();
  for (const { name } of store.getAll()) {
    if (SUPABASE_SESSION_COOKIE.test(name)) store.delete(name);
  }
}
