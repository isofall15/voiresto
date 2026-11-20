import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { hmacHex } from '@/lib/security/hash';

/**
 * Vérification en cours : l'adresse e-mail qui vient de s'inscrire et l'heure d'envoi du dernier code, conservées dans un
 * cookie SIGNÉ (HMAC) et réservé au serveur (httpOnly). Pourquoi un cookie :
 *  - fermer la page puis y revenir reprend la vérification là où elle en était (docs : prompt 10) ;
 *  - l'adresse à vérifier ne vient jamais du navigateur : on ne peut pas viser le code d'une autre adresse, et un
 *    attaquant ne peut ni vérifier ni faire renvoyer le code d'une adresse qui n'est pas la sienne ;
 *  - l'heure d'envoi permet de dire « code expiré » plutôt que « code incorrect », et d'imposer le délai de 60 secondes
 *    avant un renvoi.
 *
 * Module PUR : la clé est un paramètre (les tests de parcours l'importent pour fabriquer des cookies vieillis). Les
 * opérations sur les cookies de la requête sont dans pending-cookie.ts.
 */

export const PENDING_COOKIE_NAME = 'nearesto_pending_verification';

/** Durée de vie du cookie : 24 heures (au-delà, il faut recommencer l'inscription). */
export const PENDING_MAX_AGE_SECONDS = 24 * 60 * 60;

export type PendingVerification = {
  /** Adresse e-mail en cours de vérification (normalisée : minuscules). */
  email: string;
  /** Heure d'envoi du dernier code, en millisecondes depuis 1970. */
  sentAt: number;
};

const payloadSchema = z.strictObject({
  e: z.string().min(3).max(254),
  t: z.number().int().positive(),
});

// Préfixe de domaine : une signature produite pour un autre usage de la même clé n'est jamais acceptée ici.
const DOMAIN = 'pending-verification:';

function sign(payload: string, key: string): string {
  return hmacHex(key, `${DOMAIN}${payload}`);
}

/** Valeur du cookie : charge utile en base64url, point, signature HMAC hexadécimale. */
export function encodePending(value: PendingVerification, key: string): string {
  const payload = Buffer.from(JSON.stringify({ e: value.email, t: value.sentAt }), 'utf8').toString(
    'base64url',
  );
  return `${payload}.${sign(payload, key)}`;
}

/** Lit un cookie : nul s'il est absent, falsifié, mal formé, expiré (24 heures) ou daté du futur. */
export function decodePending(
  token: string | undefined,
  key: string,
  now: number = Date.now(),
): PendingVerification | null {
  if (!token) return null;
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
    const { e: email, t: sentAt } = parsed.data;
    if (now - sentAt > PENDING_MAX_AGE_SECONDS * 1000) return null;
    // Une heure d'envoi dans le futur (au-delà d'une minute de dérive d'horloge) n'est pas légitime.
    if (sentAt - now > 60_000) return null;
    return { email, sentAt };
  } catch {
    return null;
  }
}
