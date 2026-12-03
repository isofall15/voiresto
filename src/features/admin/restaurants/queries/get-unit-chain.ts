import 'server-only';
import type { DbClient } from '@/lib/security/identity';

/** Nombre de niveaux administratifs au plus. */
const MAX_DEPTH = 6;

/** Identifiants des unités, de la plus haute à l'unité demandée ; vide si elle n'existe pas. */
export async function getUnitChain(supabase: DbClient, unitId: string): Promise<string[]> {
  const chain: string[] = [];
  let current: string | null = unitId;
  while (current && chain.length < MAX_DEPTH) {
    const { data, error }: { data: { id: string; parent_id: string | null } | null; error: { code: string } | null } =
      await supabase.from('administrative_regions').select('id, parent_id').eq('id', current).maybeSingle();
    if (error) throw new Error(`Lecture de l'unité administrative impossible (code ${error.code})`);
    if (!data) break;
    chain.unshift(data.id);
    current = data.parent_id;
  }
  return chain;
}
