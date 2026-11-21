import { z } from 'zod';
import { decodeSigned, encodeSigned } from '@/lib/security/signed-value';
import { OTP_EXPIRY_SECONDS } from './otp';

/**
 * État de la réinitialisation du mot de passe, conservé dans deux cookies SIGNÉS (HMAC) et réservés au serveur (httpOnly).
 * Modules PURS : la clé est un paramètre (les tests de parcours les importent pour fabriquer des cookies vieillis). Les
 * opérations sur les cookies de la requête sont dans password-reset-cookies.ts.
 *
 *  1. « demande en cours » : l'adresse e-mail saisie à la demande et l'heure d'envoi du code. Posée à CHAQUE demande, que
 *     le compte existe ou non (aucune différence visible : la réponse est uniforme). L'adresse à vérifier ne vient donc
 *     jamais du navigateur ;
 *  2. « code vérifié » : posée seulement après un code VALIDE. Elle porte l'identifiant du compte, l'heure de la vérification
 *     et les jetons de la session ouverte par ce code ; seule elle autorise le choix du nouveau mot de passe, pour CETTE
 *     session (l'identifiant de la session doit être celui du cookie). Sans elle, personne, même connecté, ne peut passer par
 *     cette page pour changer son mot de passe sans connaître l'ancien.
 */

export const PENDING_RESET_COOKIE = 'nearesto_pending_reset';
export const RESET_VERIFIED_COOKIE = 'nearesto_reset_verified';

/** Durée de vie du cookie de demande : une heure (au-delà, il faut redemander un code ; le code, lui, vaut dix minutes). */
export const PENDING_RESET_MAX_AGE_SECONDS = 60 * 60;

/** Temps accordé pour choisir le nouveau mot de passe après un code valide : la durée de vie d'un code, dix minutes. */
export const RESET_VERIFIED_MAX_AGE_SECONDS = OTP_EXPIRY_SECONDS;

// Préfixes de domaine : une signature produite pour un autre usage de la même clé n'est jamais acceptée ici.
const PENDING_DOMAIN = 'pending-reset:';
const VERIFIED_DOMAIN = 'reset-verified:';

export type PendingReset = {
  /** Adresse e-mail saisie à la demande (normalisée : minuscules). */
  email: string;
  /** Heure d'envoi de la dernière demande, en millisecondes depuis 1970. */
  sentAt: number;
};

export type VerifiedReset = {
  userId: string;
  /** Heure de la vérification du code, en millisecondes depuis 1970. */
  verifiedAt: number;
  /**
   * Jetons de la session ouverte par le code, gardés ICI et nulle part ailleurs : le navigateur n'a AUCUN cookie de session de
   * Supabase tant que le mot de passe n'est pas choisi. Pourquoi : une session que l'application ne reconnaît pas (sans suivi
   * d'activité) est fermée par le proxy dès qu'une page privée est demandée, y compris par un simple préchargement de lien de
   * l'en-tête, ce qui fermerait la session dont l'étape suivante a besoin. Le cookie est signé, `httpOnly` et vaut dix minutes.
   */
  accessToken: string;
  refreshToken: string;
};

const pendingSchema = z.strictObject({
  e: z.string().min(3).max(254),
  t: z.number().int().positive(),
});

const verifiedSchema = z.strictObject({
  u: z.uuid(),
  t: z.number().int().positive(),
  a: z.string().min(20).max(3000),
  r: z.string().min(1).max(500),
});

/** Taille maximale de la valeur du cookie (un cookie dépasse très vite 4 096 octets avec son nom et ses attributs). */
const MAX_VERIFIED_COOKIE_LENGTH = 3800;

/** Une heure dans le futur (au-delà d'une minute de dérive d'horloge) n'est pas légitime. */
const MAX_CLOCK_SKEW_MS = 60_000;

function isFresh(time: number, now: number, maxAgeSeconds: number): boolean {
  if (now - time > maxAgeSeconds * 1000) return false;
  return time - now <= MAX_CLOCK_SKEW_MS;
}

export function encodePendingReset(value: PendingReset, key: string): string {
  return encodeSigned(PENDING_DOMAIN, { e: value.email, t: value.sentAt }, key);
}

/** Lit le cookie de demande : nul s'il est absent, falsifié, mal formé, expiré (une heure) ou daté du futur. */
export function decodePendingReset(
  token: string | undefined,
  key: string,
  now: number = Date.now(),
): PendingReset | null {
  const payload = decodeSigned(PENDING_DOMAIN, token, key, pendingSchema);
  if (!payload || !isFresh(payload.t, now, PENDING_RESET_MAX_AGE_SECONDS)) return null;
  return { email: payload.e, sentAt: payload.t };
}

export function encodeVerifiedReset(value: VerifiedReset, key: string): string {
  const encoded = encodeSigned(
    VERIFIED_DOMAIN,
    { u: value.userId, t: value.verifiedAt, a: value.accessToken, r: value.refreshToken },
    key,
  );
  // Un cookie trop gros serait refusé en silence par le navigateur : mieux vaut une erreur franche (réponse générique).
  if (encoded.length > MAX_VERIFIED_COOKIE_LENGTH) {
    throw new Error('Cookie « code vérifié » trop volumineux');
  }
  return encoded;
}

/** Lit le cookie « code vérifié » : nul s'il est absent, falsifié, mal formé, périmé (dix minutes) ou daté du futur. */
export function decodeVerifiedReset(
  token: string | undefined,
  key: string,
  now: number = Date.now(),
): VerifiedReset | null {
  const payload = decodeSigned(VERIFIED_DOMAIN, token, key, verifiedSchema);
  if (!payload || !isFresh(payload.t, now, RESET_VERIFIED_MAX_AGE_SECONDS)) return null;
  return {
    userId: payload.u,
    verifiedAt: payload.t,
    accessToken: payload.a,
    refreshToken: payload.r,
  };
}
