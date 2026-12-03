import 'server-only';
import type { DbClient } from '@/lib/security/identity';
import type { Json } from '@/lib/supabase/database.types';
import { EXPORT_MAX_ROWS, type ExportFile } from '../schemas/outcomes';
import { readAdminRpcError } from './admin-rpc';
import { toCsv, type CsvValue } from './csv';

/** PostgREST rend au plus 1 000 lignes par requête : l'export lit par tranches. */
const CHUNK = 1000;

type Chunk<TRow> = { data: TRow[] | null; error: { code: string } | null };

/**
 * Lit les lignes d'une liste, tranche par tranche, jusqu'au plafond. Une ligne de plus est demandée pour savoir si la liste
 * dépasse le plafond.
 */
export async function collectRows<TRow>(
  readRange: (from: number, to: number) => PromiseLike<Chunk<TRow>>,
): Promise<{ rows: TRow[]; capped: boolean }> {
  const rows: TRow[] = [];
  while (rows.length <= EXPORT_MAX_ROWS) {
    const to = Math.min(rows.length + CHUNK - 1, EXPORT_MAX_ROWS);
    const { data, error } = await readRange(rows.length, to);
    if (error) throw new Error(`Lecture de l'export impossible (code ${error.code})`);
    const batch = data ?? [];
    const asked = to - rows.length + 1;
    rows.push(...batch);
    if (batch.length < asked) break;
  }
  return { rows: rows.slice(0, EXPORT_MAX_ROWS), capped: rows.length > EXPORT_MAX_ROWS };
}

type BuildExport = {
  supabase: DbClient;
  list: 'restaurants' | 'subscriptions' | 'payments';
  headers: readonly string[];
  rows: readonly (readonly CsvValue[])[];
  capped: boolean;
  /** Filtres appliqués, pour le journal ; jamais le texte tapé. */
  filters: Record<string, Json>;
};

/**
 * Écrit l'export au journal PUIS rend le fichier : la base revérifie la permission d'export et celle de la liste. Sans trace
 * écrite, aucun fichier n'est rendu.
 */
export async function buildExport({ supabase, list, headers, rows, capped, filters }: BuildExport): Promise<ExportFile> {
  const { error } = await supabase.rpc('admin_log_export', {
    p_list: list,
    p_rows: rows.length,
    p_filters: filters,
  });
  if (error) readAdminRpcError(error, 'Export');

  const day = new Date().toISOString().slice(0, 10);
  return {
    filename: `voiresto-${list}-${day}.csv`,
    content: toCsv(headers, rows),
    rows: rows.length,
    capped,
  };
}
