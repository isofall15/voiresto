import 'server-only';
import {
  checkRateLimit,
  enforceRateLimit,
  type RateLimitDecision,
  type RateLimitRule,
} from '@/lib/security/rate-limit';
import { getHmacKey, getRateLimiter, getRequestContext } from '@/lib/security/services';

/**
 * Limite PAR ADRESSE E-MAIL, quelle que soit l'adresse IP : s'ajoute à la limite par adresse IP de `safeAction`.
 * Pourquoi les deux : la limite par IP freine un même poste qui essaie beaucoup d'adresses ; la limite par adresse
 * freine plusieurs postes (attaque distribuée, réseau mobile partagé) qui visent la même adresse, notamment pour
 * deviner un code à six chiffres. La clé est condensée (HMAC) : l'adresse n'est jamais écrite dans le magasin.
 *
 * Lève `RateLimitedError` (code « RATE_LIMITED », délai d'attente) si la limite est atteinte. Retourne la décision (tentatives
 * restantes) : la demande de réinitialisation s'en sert pour décider du défi.
 */
export async function enforceEmailRateLimit(
  rule: RateLimitRule,
  route: string,
  email: string,
): Promise<RateLimitDecision> {
  return enforceRateLimit({
    limiter: getRateLimiter(),
    rule,
    route,
    // Valeur fixe à la place de l'adresse IP : la clé ne dépend que de la règle, de la route et de l'adresse e-mail.
    ip: 'any',
    identifier: email,
    hmacKey: getHmacKey(),
  });
}

/**
 * Limite PAR COUPLE (adresse e-mail + adresse IP) : la clé dépend de la règle, de la route, de l'adresse condensée ET de
 * l'adresse IP condensée (connexion, prompt 11). Un attaquant qui change d'adresse IP repart de zéro pour ce couple, mais
 * la limite par adresse IP seule (`safeAction`) le rattrape ; le titulaire qui se trompe depuis son poste n'est pas bloqué
 * par un attaquant qui vise son adresse depuis un autre poste. Retourne la décision (tentatives restantes) : l'appelant s'en
 * sert pour consigner l'avant-dernière tentative ratée dans l'audit.
 *
 * Lève `RateLimitedError` (code « RATE_LIMITED », délai d'attente) si la limite est atteinte.
 */
export async function enforceEmailAndIpRateLimit(
  rule: RateLimitRule,
  route: string,
  email: string,
): Promise<RateLimitDecision> {
  const context = await getRequestContext();
  return enforceRateLimit({
    limiter: getRateLimiter(),
    rule,
    route,
    ip: context.ip,
    identifier: email,
    hmacKey: getHmacKey(),
  });
}

/**
 * Compteur PAR ADRESSE IP SEULE (aucun identifiant de saisie), qui ne bloque JAMAIS : il sert de SEUIL. Retourne la décision
 * (`allowed: false` une fois la limite de la règle atteinte). La demande de réinitialisation s'en sert pour exiger le défi quand
 * une même adresse IP multiplie les demandes, quelles que soient les adresses e-mail visées.
 */
export async function checkIpRateLimit(
  rule: RateLimitRule,
  route: string,
): Promise<RateLimitDecision> {
  const context = await getRequestContext();
  return checkRateLimit({
    limiter: getRateLimiter(),
    rule,
    route,
    ip: context.ip,
    hmacKey: getHmacKey(),
  });
}

/**
 * Limite PAR COMPTE (identifiant de l'utilisateur connecté), quelle que soit l'adresse IP : la clé est condensée (HMAC), comme
 * celle des adresses e-mail. Lève `RateLimitedError` (code « RATE_LIMITED », délai d'attente) si la limite est atteinte.
 */
export async function enforceUserRateLimit(
  rule: RateLimitRule,
  route: string,
  userId: string,
): Promise<RateLimitDecision> {
  return enforceRateLimit({
    limiter: getRateLimiter(),
    rule,
    route,
    ip: 'any',
    identifier: userId,
    hmacKey: getHmacKey(),
  });
}
