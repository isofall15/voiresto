import 'server-only';
import { z } from 'zod';
import { SEARCH_NAME_MAX_LENGTH, SEARCH_NAME_MIN_LENGTH } from '@/features/search/types/search';
import type { DbClient } from '@/lib/security/identity';
import { CANDIDATES_LIMIT } from '../schemas/sponsorship';

/**
 * Restaurants auxquels offrir une mise en avant, cherchés par leur nom dans toute la plateforme (la recherche publique,
 * elle, exige une zone ou une position). La fonction de la base exige « ads:manage » et ne rend que les restaurants visibles
 * du public (les seuls éligibles), sans donner de droit de lecture sur les fiches.
 */
export type SponsorshipCandidate = { id: string; name: string; slug: string };

const row = z.object({ id: z.string(), name: z.string(), slug: z.string() });

/** Nom tapé, nettoyé ; nul s'il est trop court ou trop long pour être cherché. */
export function candidateQuery(value: string): string | null {
  const name = value.trim().replace(/\s+/g, ' ');
  return name.length >= SEARCH_NAME_MIN_LENGTH && name.length <= SEARCH_NAME_MAX_LENGTH ? name : null;
}

export async function findCandidates(supabase: DbClient, name: string): Promise<SponsorshipCandidate[]> {
  const { data, error } = await supabase.rpc('admin_find_sponsorship_candidates', {
    p_query: name,
    p_limit: CANDIDATES_LIMIT,
  });
  if (error) throw new Error(`Recherche des restaurants impossible (code ${error.code})`);
  return z.array(row).parse(data);
}
