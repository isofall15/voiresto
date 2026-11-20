import 'server-only';
import { enforceRateLimit, type RateLimitRule } from '@/lib/security/rate-limit';
import { getHmacKey, getRateLimiter } from '@/lib/security/services';

/**
 * Limite PAR ADRESSE E-MAIL, quelle que soit l'adresse IP : s'ajoute à la limite par adresse IP de `safeAction`.
 * Pourquoi les deux : la limite par IP freine un même poste qui essaie beaucoup d'adresses ; la limite par adresse
 * freine plusieurs postes (attaque distribuée, réseau mobile partagé) qui visent la même adresse, notamment pour
 * deviner un code à six chiffres. La clé est condensée (HMAC) : l'adresse n'est jamais écrite dans le magasin.
 *
 * Lève `RateLimitedError` (code « RATE_LIMITED », délai d'attente) si la limite est atteinte.
 */
export async function enforceEmailRateLimit(
  rule: RateLimitRule,
  route: string,
  email: string,
): Promise<void> {
  await enforceRateLimit({
    limiter: getRateLimiter(),
    rule,
    route,
    // Valeur fixe à la place de l'adresse IP : la clé ne dépend que de la règle, de la route et de l'adresse e-mail.
    ip: 'any',
    identifier: email,
    hmacKey: getHmacKey(),
  });
}
