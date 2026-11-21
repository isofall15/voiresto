import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { hmacHex } from './hash';
import type { AppRole } from './permissions';

/**
 * Politique d'EXPIRATION DES SESSIONS de l'application (docs/security.md, section 8). Module PUR : la clé et l'heure sont
 * des paramètres (les tests de parcours l'importent pour fabriquer des cookies vieillis, le proxy et le serveur y lisent le
 * même format).
 *
 * Pourquoi un mécanisme à nous, en plus de Supabase Auth : le délai d'inactivité de Supabase est un réglage UNIQUE du projet
 * (et réservé à certaines offres), alors que la règle demandée dépend du RÔLE : 7 jours pour un restaurateur, 30 minutes pour
 * un administrateur. L'application consigne donc, dans un cookie SIGNÉ (HMAC) et réservé au serveur (httpOnly), le début de
 * la session, l'heure de la dernière activité et la limite d'inactivité du compte :
 *  - ouvert à la connexion (et à la vérification de l'adresse e-mail, qui ouvre aussi une session) ;
 *  - renouvelé par le proxy à chaque requête d'un espace privé (fenêtre glissante) ;
 *  - lu par la garde `requireUser` et par le proxy, qui refusent une session expirée.
 *
 * Trois durées : le jeton d'accès (courte durée, réglage de Supabase), l'inactivité maximale (rôle) et la durée ABSOLUE
 * maximale de la session (variable SESSION_MAX_AGE_DAYS, 30 jours par défaut).
 */

export const SESSION_ACTIVITY_COOKIE = 'nearesto_session_activity';

/** Inactivité maximale d'un restaurateur : 7 jours. */
export const RESTAURATEUR_IDLE_SECONDS = 7 * 24 * 60 * 60;

/** Inactivité maximale d'un administrateur (rôle « admin » ou « superadmin ») : 30 minutes. */
export const ADMIN_IDLE_SECONDS = 30 * 60;

/** Durée absolue maximale par défaut d'une session, en jours (variable SESSION_MAX_AGE_DAYS). */
export const DEFAULT_SESSION_MAX_AGE_DAYS = 30;

/** Le cookie d'activité n'est réécrit que si la dernière écriture date d'au moins une minute (évite une écriture par requête). */
export const ACTIVITY_REFRESH_INTERVAL_MS = 60_000;

/** Limite d'inactivité d'un compte selon ses rôles : la plus stricte s'applique (un administrateur reste un administrateur). */
export function idleLimitSecondsFor(roles: readonly AppRole[]): number {
  return roles.includes('admin') || roles.includes('superadmin')
    ? ADMIN_IDLE_SECONDS
    : RESTAURATEUR_IDLE_SECONDS;
}

/** Durée absolue maximale, en jours : entier de 1 à 365, sinon la valeur par défaut (la validation du démarrage refuse le reste). */
export function parseSessionMaxAgeDays(raw: string | number | undefined): number {
  const value = typeof raw === 'string' ? Number(raw.trim() === '' ? Number.NaN : raw) : raw;
  if (value === undefined || !Number.isInteger(value) || value < 1 || value > 365) {
    return DEFAULT_SESSION_MAX_AGE_DAYS;
  }
  return value;
}

/** Durée absolue maximale, en secondes. */
export function sessionMaxAgeSeconds(raw: string | number | undefined): number {
  return parseSessionMaxAgeDays(raw) * 24 * 60 * 60;
}

export type SessionActivity = {
  /** Compte auquel appartient la session (jamais valable pour un autre compte). */
  userId: string;
  /** Début de la session, en millisecondes depuis 1970. */
  startedAt: number;
  /** Dernière activité, en millisecondes depuis 1970. */
  lastActivity: number;
  /** Limite d'inactivité du compte à la connexion, en secondes (7 jours ou 30 minutes). */
  idleLimitSeconds: number;
};

/** Activité d'une session qui s'ouvre maintenant. */
export function startActivity(userId: string, roles: readonly AppRole[], now: number): SessionActivity {
  return { userId, startedAt: now, lastActivity: now, idleLimitSeconds: idleLimitSecondsFor(roles) };
}

/** Même session, dernière activité à `now`. */
export function touchActivity(activity: SessionActivity, now: number): SessionActivity {
  return { ...activity, lastActivity: now };
}

export function shouldRefreshActivity(activity: SessionActivity, now: number): boolean {
  return now - activity.lastActivity >= ACTIVITY_REFRESH_INTERVAL_MS;
}

export type SessionVerdict =
  | { valid: true }
  | { valid: false; reason: 'missing' | 'wrong_user' | 'idle' | 'max_age' | 'role_changed' };

/**
 * La session est-elle encore valable à l'instant `now` ?
 *  - `missing` : aucun cookie d'activité (absent, falsifié ou illisible) : une session que l'application n'a pas ouverte
 *    n'est pas acceptée (refus par défaut) ;
 *  - `wrong_user` : le cookie appartient à un autre compte que celui de la session ;
 *  - `max_age` : la durée absolue maximale est dépassée, quelle que soit l'activité ;
 *  - `role_changed` : la limite d'inactivité du cookie (rôle à la connexion) n'est plus celle des rôles ACTUELS du compte
 *    (`roleIdleSeconds`) : le compte a été promu ou rétrogradé depuis la connexion. Un changement de privilèges exige de se
 *    RECONNECTER : la nouvelle session porte la bonne limite (30 minutes pour un administrateur). Sans cette règle, un
 *    administrateur fraîchement promu garderait 7 jours d'inactivité jusqu'à sa prochaine connexion, et le proxy, qui ne
 *    connaît que la limite du cookie, ne pourrait pas appliquer la règle des 30 minutes ;
 *  - `idle` : trop longtemps sans activité, selon la limite inscrite dans le cookie (7 jours ou 30 minutes).
 */
export function evaluateSession(
  activity: SessionActivity | null,
  now: number,
  options: { userId?: string; roleIdleSeconds?: number; maxAgeSeconds: number },
): SessionVerdict {
  if (!activity) return { valid: false, reason: 'missing' };
  if (options.userId !== undefined && activity.userId !== options.userId) {
    return { valid: false, reason: 'wrong_user' };
  }
  if (now - activity.startedAt > options.maxAgeSeconds * 1000) {
    return { valid: false, reason: 'max_age' };
  }
  if (options.roleIdleSeconds !== undefined && activity.idleLimitSeconds !== options.roleIdleSeconds) {
    return { valid: false, reason: 'role_changed' };
  }
  if (now - activity.lastActivity > activity.idleLimitSeconds * 1000) {
    return { valid: false, reason: 'idle' };
  }
  return { valid: true };
}

// ---------------------------------------------------------------------------------------------------------
// Cookie signé
// ---------------------------------------------------------------------------------------------------------

const payloadSchema = z.strictObject({
  u: z.uuid(),
  s: z.number().int().positive(),
  a: z.number().int().positive(),
  i: z.number().int().positive(),
});

// Préfixe de domaine : une signature produite pour un autre usage de la même clé n'est jamais acceptée ici.
const DOMAIN = 'session-activity:';

function sign(payload: string, key: string): string {
  return hmacHex(key, `${DOMAIN}${payload}`);
}

/** Valeur du cookie : charge utile en base64url, point, signature HMAC hexadécimale. */
export function encodeActivity(value: SessionActivity, key: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      u: value.userId,
      s: value.startedAt,
      a: value.lastActivity,
      i: value.idleLimitSeconds,
    }),
    'utf8',
  ).toString('base64url');
  return `${payload}.${sign(payload, key)}`;
}

/** Lit un cookie : nul s'il est absent, falsifié, mal formé ou daté du futur (au-delà d'une minute de dérive d'horloge). */
export function decodeActivity(
  token: string | undefined,
  key: string,
  now: number = Date.now(),
): SessionActivity | null {
  if (!token || !key) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, signature] = parts as [string, string];

  const expected = sign(payload, key);
  if (signature.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;

  try {
    const parsed = payloadSchema.safeParse(
      JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')),
    );
    if (!parsed.success) return null;
    const { u: userId, s: startedAt, a: lastActivity, i: idleLimitSeconds } = parsed.data;
    if (startedAt - now > 60_000 || lastActivity - now > 60_000) return null;
    if (lastActivity < startedAt) return null;
    return { userId, startedAt, lastActivity, idleLimitSeconds };
  } catch {
    return null;
  }
}
