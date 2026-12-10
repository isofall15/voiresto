/**
 * Anti-doublons, compteurs et plafond des alertes (phase 31). Une panne répétée ne doit pas envoyer cent e-mails : une alerte par
 * événement et par heure, et au plus six alertes par heure en tout (les e-mails d'alerte partagent le quota d'envoi du prestataire
 * SMTP).
 *
 * L'état est dans Redis (Upstash, déjà utilisé par la limitation de débit) pour être partagé entre les instances du serveur.
 * Si Redis ne répond pas, l'état se replie sur la mémoire de l'instance : mieux vaut une alerte en double qu'aucune alerte.
 */

export const ALERT_WINDOW_SECONDS = 3600;
export const MAX_ALERTS_PER_HOUR = 6;

/** Ce que le magasin attend de Redis (sous-ensemble de @upstash/redis, remplaçable dans les tests). */
export interface AlertRedis {
  set(key: string, value: string, options: { nx: true; ex: number }): Promise<string | null>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

export type AlertStore = {
  /** Vrai si cette alerte peut partir (première dans la fenêtre pour cette clé). */
  claim(key: string, ttlSeconds?: number): Promise<boolean>;
  /** Vrai si le plafond horaire n'est pas atteint (et décompte une alerte). */
  budget(): Promise<boolean>;
  /** Compte un événement dans la fenêtre fixe courante de `windowSeconds` secondes et retourne le total de cette fenêtre. */
  count(key: string, windowSeconds: number): Promise<number>;
};

const PREFIX = 'nearesto:alert:';

export function createAlertStore(
  options: { redis?: AlertRedis | undefined; now?: () => number } = {},
): AlertStore {
  const now = options.now ?? Date.now;
  const claims = new Map<string, number>();
  const budgets = new Map<string, number>();
  const counters = new Map<string, number>();

  const claimLocal = (key: string, ttlSeconds: number): boolean => {
    const until = claims.get(key);
    if (until !== undefined && until > now()) return false;
    claims.set(key, now() + ttlSeconds * 1000);
    return true;
  };

  const hourStamp = (): string => new Date(now()).toISOString().slice(0, 13);

  const budgetLocal = (): boolean => {
    const stamp = hourStamp();
    const used = (budgets.get(stamp) ?? 0) + 1;
    budgets.clear();
    budgets.set(stamp, used);
    return used <= MAX_ALERTS_PER_HOUR;
  };

  const bucketOf = (windowSeconds: number): number => Math.floor(now() / (windowSeconds * 1000));

  const countLocal = (key: string, windowSeconds: number): number => {
    const bucketKey = `${key}:${bucketOf(windowSeconds)}`;
    // Les fenêtres terminées ne servent plus : on ne garde que la courante.
    for (const existing of counters.keys()) {
      if (existing.startsWith(`${key}:`) && existing !== bucketKey) counters.delete(existing);
    }
    const total = (counters.get(bucketKey) ?? 0) + 1;
    counters.set(bucketKey, total);
    return total;
  };

  const { redis } = options;
  return {
    async claim(key, ttlSeconds = ALERT_WINDOW_SECONDS) {
      if (redis) {
        try {
          return (await redis.set(`${PREFIX}${key}`, '1', { nx: true, ex: ttlSeconds })) === 'OK';
        } catch {
          // Redis indisponible : repli sur la mémoire de l'instance.
        }
      }
      return claimLocal(key, ttlSeconds);
    },
    async budget() {
      if (redis) {
        try {
          const key = `${PREFIX}budget:${hourStamp()}`;
          const used = await redis.incr(key);
          if (used === 1) await redis.expire(key, 2 * ALERT_WINDOW_SECONDS);
          return used <= MAX_ALERTS_PER_HOUR;
        } catch {
          // Repli sur la mémoire de l'instance.
        }
      }
      return budgetLocal();
    },
    async count(key, windowSeconds) {
      if (redis) {
        try {
          const redisKey = `${PREFIX}count:${key}:${bucketOf(windowSeconds)}`;
          const total = await redis.incr(redisKey);
          if (total === 1) await redis.expire(redisKey, 2 * windowSeconds);
          return total;
        } catch {
          // Repli sur la mémoire de l'instance.
        }
      }
      return countLocal(key, windowSeconds);
    },
  };
}
