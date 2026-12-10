import 'server-only';
import { createPublicClient } from '@/lib/supabase/public';
import { logger } from '@/lib/security/logger';

/**
 * Vérification de santé (phase 31, docs/runbooks/supervision.md). Une seule question : la base répond-elle ? La réponse ne contient
 * JAMAIS de détail (ni version, ni nom de table, ni message d'erreur, ni état d'un service tiers) : « ok » ou « degraded ».
 *
 * La lecture passe par le client PUBLIC (clé anon, politique RLS d'un visiteur) : aucune clé de service. Le résultat est gardé 20 secondes
 * en mémoire et une seule vérification à la fois est en cours : même sous une rafale d'appels, la base reçoit au plus trois requêtes par
 * minute et par instance.
 */

export type HealthStatus = 'ok' | 'degraded';

/** Retourne vrai si la base répond ; ne lève jamais. */
export type HealthProbe = () => Promise<boolean>;

export const HEALTH_CACHE_MS = 20_000;
export const HEALTH_TIMEOUT_MS = 3_000;

export function createHealthChecker(options: { probe: HealthProbe; now?: () => number; ttlMs?: number }) {
  const now = options.now ?? Date.now;
  const ttl = options.ttlMs ?? HEALTH_CACHE_MS;
  let cached: { status: HealthStatus; at: number } | null = null;
  let pending: Promise<HealthStatus> | null = null;

  async function refresh(): Promise<HealthStatus> {
    let healthy = false;
    try {
      healthy = await options.probe();
    } catch {
      healthy = false;
    }
    const status: HealthStatus = healthy ? 'ok' : 'degraded';
    cached = { status, at: now() };
    return status;
  }

  return {
    async check(): Promise<HealthStatus> {
      if (cached && now() - cached.at < ttl) return cached.status;
      pending ??= refresh().finally(() => {
        pending = null;
      });
      return pending;
    },
  };
}

/** Sonde réelle : une lecture d'une ligne du référentiel public des pays, avec un délai maximal. */
export const databaseProbe: HealthProbe = async () => {
  try {
    const { error } = await createPublicClient()
      .from('countries')
      .select('id')
      .limit(1)
      .abortSignal(AbortSignal.timeout(HEALTH_TIMEOUT_MS));
    if (error) {
      // Code seulement, jamais le message (il pourrait citer une requête ou une adresse).
      logger.error('health_database_unreachable', { code: error.code });
      return false;
    }
    return true;
  } catch (error) {
    logger.error('health_database_unreachable', { cause: error });
    return false;
  }
};

export const healthChecker = createHealthChecker({ probe: databaseProbe });
