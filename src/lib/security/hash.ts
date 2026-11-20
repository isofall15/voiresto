import { createHmac } from 'node:crypto';

/**
 * Condensation par HMAC-SHA256 (hexadécimal, 64 caractères) des valeurs qui ne doivent JAMAIS apparaître en clair
 * dans les journaux, le journal d'audit ou les clés de limitation de débit : adresses IP, adresses e-mail,
 * identifiants de saisie. La clé (SECURITY_HMAC_KEY) est propre à chaque environnement : une même adresse a donc
 * des empreintes différentes en préproduction et en production, et aucune empreinte ne se retrouve sans la clé.
 *
 * Fonction pure : la clé est un paramètre (les tests n'ont pas besoin des variables d'environnement). Le code
 * serveur passe par `hashWithServerKey` (voir src/lib/security/request-context.ts).
 */
export function hmacHex(key: string, value: string): string {
  return createHmac('sha256', key).update(value).digest('hex');
}

/** Normalisation d'un identifiant de saisie (e-mail, nom) avant condensation : même empreinte quelle que soit la casse. */
export function normalizeIdentifier(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase();
}
