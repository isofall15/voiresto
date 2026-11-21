import { timingSafeEqual } from 'node:crypto';
import type { z } from 'zod';
import { hmacHex } from './hash';

/**
 * Valeur SIGNÉE (HMAC-SHA256) destinée à un cookie réservé au serveur : une charge utile JSON, un point, une signature.
 * Module PUR : la clé est un paramètre (les tests de parcours l'importent pour fabriquer des cookies vieillis).
 *
 * Chaque usage a son PRÉFIXE DE DOMAINE (« pending-reset: », « reset-verified: »...) : une signature produite pour un
 * usage n'est jamais acceptée pour un autre, même avec la même clé. La charge utile est revalidée par un schéma STRICT
 * après la vérification de la signature ; les durées de vie sont contrôlées par l'appelant (heure dans la charge utile).
 */

function sign(domain: string, payload: string, key: string): string {
  return hmacHex(key, `${domain}${payload}`);
}

/** Valeur du cookie : charge utile en base64url, point, signature hexadécimale. */
export function encodeSigned(domain: string, payload: unknown, key: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${sign(domain, body, key)}`;
}

/**
 * Lit une valeur signée : nulle si elle est absente, mal formée, falsifiée (signature d'un autre usage ou d'une autre clé
 * comprise) ou si la charge utile ne respecte pas le schéma. Ne dit jamais pourquoi (aucune information pour un attaquant).
 */
export function decodeSigned<TSchema extends z.ZodType>(
  domain: string,
  token: string | undefined,
  key: string,
  schema: TSchema,
): z.output<TSchema> | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, signature] = parts as [string, string];

  const expected = sign(domain, body, key);
  if (signature.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;

  try {
    const parsed = schema.safeParse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
