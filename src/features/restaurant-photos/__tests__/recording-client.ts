import { vi } from 'vitest';

/**
 * Faux client Supabase DE L'UTILISATEUR pour les tests des photos : enregistre chaque requête (table, opération, charge utile,
 * filtres) et rend les résultats prévus par le test, dans l'ordre. Le stockage est un double dont chaque méthode est surveillée.
 * Aucun réseau, aucune base : seule la LOGIQUE du serveur est testée ici ; le comportement réel de la base et du stockage est
 * vérifié par les tests d'intégration (tests/supabase/restaurant-management.test.ts).
 */
export type Call = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };
export type Outcome = { data?: unknown; error?: { code: string; message: string } | null; count?: number | null };

export function createRecordingClient() {
  const calls: Call[] = [];
  const outcomes: Record<string, Outcome[]> = {};

  function nextOutcome(key: string): Outcome {
    const queue = outcomes[key] ?? [];
    const outcome = queue.length > 1 ? queue.shift() : queue[0];
    return { data: null, error: null, ...(outcome ?? {}) };
  }

  function builder(table: string, op: string, payload?: unknown) {
    const call: Call = { table, op, payload, filters: [] };
    calls.push(call);
    const settle = () => nextOutcome(`${table}.${op}`);
    const chain: Record<string, unknown> = {
      eq: (column: string, value: unknown) => {
        call.filters.push([column, value]);
        return chain;
      },
      in: (column: string, value: unknown) => {
        call.filters.push([column, value]);
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      select: () => chain,
      single: async () => settle(),
      maybeSingle: async () => settle(),
      then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) =>
        Promise.resolve(settle()).then(resolve, reject),
    };
    return chain;
  }

  const storage = {
    createSignedUploadUrl: vi.fn(async (path: string) => ({ data: { signedUrl: `https://exemple.test/${path}`, token: `jeton-${path}`, path }, error: null })) as ReturnType<typeof vi.fn>,
    remove: vi.fn(async () => ({ data: [], error: null })) as ReturnType<typeof vi.fn>,
    list: vi.fn(async () => ({ data: [], error: null })) as ReturnType<typeof vi.fn>,
    download: vi.fn(async () => ({ data: null, error: { message: 'absent' } })) as ReturnType<typeof vi.fn>,
    createSignedUrls: vi.fn(async () => ({ data: [], error: null })) as ReturnType<typeof vi.fn>,
  };

  const client = {
    from: (table: string) => ({
      insert: (payload: unknown) => builder(table, 'insert', payload),
      update: (payload: unknown) => builder(table, 'update', payload),
      delete: () => builder(table, 'delete'),
      select: () => builder(table, 'select'),
    }),
    storage: { from: () => storage },
  };

  return { client, calls, outcomes, storage, callsTo: (table: string, op: string) => calls.filter((c) => c.table === table && c.op === op) };
}
