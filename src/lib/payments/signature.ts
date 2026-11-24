import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Outils de signature des webhooks, communs à tous les prestataires (aucun import de projet : utilisable aussi par les scripts
 * et les tests de parcours). Le format signé par la plupart des prestataires est `{horodatage}.{corps brut}` avec HMAC-SHA256
 * en hexadécimal ; un adaptateur dont le format diffère n'utilise que les fonctions utiles.
 */

/** Écart maximal toléré entre l'horodatage d'un webhook et l'heure du serveur, en secondes (fenêtre de rejeu). */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

/** HMAC-SHA256 d'un message, en hexadécimal. */
export function hmacSha256Hex(secret: string, message: string): string {
  return createHmac('sha256', secret).update(message, 'utf8').digest('hex');
}

/**
 * Comparaison de deux signatures hexadécimales en temps constant : la durée ne dépend pas du nombre de caractères identiques
 * (pas d'attaque par mesure du temps). Deux longueurs différentes ne sont jamais égales (la longueur d'une signature n'est pas
 * un secret).
 */
export function safeEqualHex(received: string, expected: string): boolean {
  if (!/^[0-9a-fA-F]+$/.test(received) || received.length !== expected.length) return false;
  const a = Buffer.from(received, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/**
 * Vrai si l'horodatage (secondes depuis 1970) est dans la fenêtre de rejeu autour de l'heure `now`, dans les deux sens (un
 * horodatage du futur lointain est refusé comme un horodatage trop ancien).
 */
export function isFreshTimestamp(
  timestampSeconds: number,
  now: Date,
  toleranceSeconds: number = WEBHOOK_TOLERANCE_SECONDS,
): boolean {
  if (!Number.isFinite(timestampSeconds)) return false;
  return Math.abs(now.getTime() / 1000 - timestampSeconds) <= toleranceSeconds;
}
