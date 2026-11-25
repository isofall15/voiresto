import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Authentification d'une tâche planifiée (Vercel Cron, docs/architecture.md ADR-005, docs/runbooks/cron.md).
 *
 * Vercel appelle la route avec `Authorization: Bearer <CRON_SECRET>` (la variable du projet). Cette fonction PURE (le secret attendu
 * est un paramètre : les tests n'ont pas besoin de l'environnement) refuse tout le reste :
 *  - en-tête absent, ou autre schéma que « Bearer » (Basic, jeton nu...) ;
 *  - secret différent ;
 *  - secret attendu vide ou trop court (une route de tâche ne s'ouvre jamais « par défaut »).
 *
 * La comparaison est À TEMPS CONSTANT : on compare les empreintes SHA-256 des deux valeurs (longueur fixe, donc ni la longueur du
 * secret ni le premier octet différent ne se devinent par le temps de réponse), avec `timingSafeEqual`.
 */
export type CronAuthFailure = 'missing_header' | 'malformed_header' | 'bad_secret';

export type CronAuthResult = { ok: true } | { ok: false; reason: CronAuthFailure };

/** Longueur minimale d'un secret de tâche (la même que la validation de l'environnement). */
export const MIN_CRON_SECRET_LENGTH = 32;

const BEARER_PATTERN = /^Bearer ([^\s]+)$/i;

function digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

export function verifyCronSecret(
  authorization: string | null | undefined,
  expectedSecret: string | null | undefined,
): CronAuthResult {
  // Fermé par défaut : sans secret attendu valable, aucune requête n'est acceptée, quelle qu'elle soit.
  if (typeof expectedSecret !== 'string' || expectedSecret.length < MIN_CRON_SECRET_LENGTH) {
    return { ok: false, reason: 'bad_secret' };
  }
  if (typeof authorization !== 'string' || authorization === '') {
    return { ok: false, reason: 'missing_header' };
  }
  const match = BEARER_PATTERN.exec(authorization);
  if (!match?.[1]) return { ok: false, reason: 'malformed_header' };

  const equal = timingSafeEqual(digest(match[1]), digest(expectedSecret));
  return equal ? { ok: true } : { ok: false, reason: 'bad_secret' };
}
