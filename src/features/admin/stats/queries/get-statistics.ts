import 'server-only';
import { z } from 'zod';
import type { DbClient } from '@/lib/security/identity';
import { readAdminRpcError } from '../../services/admin-rpc';
import type { Period } from '../schemas/period';

const count = z.number().int().nonnegative();
const byStatus = z.record(z.string(), count);

const statisticsSchema = z.object({
  users: z.object({ total: count, suspended: count }),
  restaurants: z.object({ total: count, by_status: byStatus }),
  visible_restaurants: count,
  by_country: z.array(
    z.object({
      iso2: z.string(),
      names: z.record(z.string(), z.unknown()).nullable(),
      total: count,
      by_status: byStatus,
    }),
  ),
  subscriptions: byStatus,
  revenue: z.array(
    z.object({
      month: z.string(),
      currency_code: z.string(),
      decimals: count,
      payments: count,
      gross_minor: z.number().int(),
      refunded_minor: z.number().int(),
    }),
  ),
});

export type Statistics = z.infer<typeof statisticsSchema>;

/** Durée de conservation des chiffres en mémoire du serveur. */
export const STATISTICS_TTL_MS = 60_000;
const MAX_ENTRIES = 20;

const cache = new Map<string, { at: number; value: Statistics }>();

/**
 * Chiffres globaux, calculés EN BASE par « admin_statistics » (aucune ligne n'est chargée ici). Ils sont les mêmes pour tous
 * ceux qui ont « stats:read » : ils sont gardés une minute en mémoire. L'APPELANT DOIT avoir vérifié la permission avant
 * (la garde de la page le fait) : une valeur gardée n'est pas revérifiée par la base.
 */
export async function getStatistics(supabase: DbClient, period: Period, now: number = Date.now()): Promise<Statistics> {
  const key = `${period.from}:${period.to}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < STATISTICS_TTL_MS) return hit.value;

  const { data, error } = await supabase.rpc('admin_statistics', { p_from: period.from, p_to: period.to });
  if (error) readAdminRpcError(error, 'Statistiques');
  const value = statisticsSchema.parse(data);

  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(key, { at: now, value });
  return value;
}

/** Vide la mémoire (tests). */
export function clearStatisticsCache(): void {
  cache.clear();
}
