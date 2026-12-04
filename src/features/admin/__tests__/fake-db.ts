/**
 * Double du client Supabase des tests de l'administration : il enregistre chaque requête (table, opération, colonnes,
 * filtres, tranche) et rend les résultats prévus par le test, dans l'ordre, par clé « table.opération ». La RLS, elle, est
 * éprouvée sur la vraie base (supabase/tests/database/34-admin-space.test.sql et 35-admin-management.test.sql). Les appels de
 * fonctions de la base (« rpc ») sont enregistrés à part et répondent par clé « rpc.nom ».
 */
export type Call = {
  table: string;
  op: 'select' | 'insert' | 'update' | 'delete';
  columns?: string;
  payload?: unknown;
  filters: [string, ...unknown[]][];
  range?: [number, number];
};

export type Outcome = {
  data?: unknown;
  count?: number | null;
  error?: { code: string; message?: string } | null;
};

export function fakeDb() {
  const calls: Call[] = [];
  const outcomes: Record<string, Outcome[]> = {};
  const rpcs: { name: string; args: Record<string, unknown> | undefined }[] = [];

  function next(key: string): Outcome | undefined {
    const queue = outcomes[key] ?? [];
    return queue.length > 1 ? queue.shift() : queue[0];
  }

  // Une requête n'est enregistrée que lorsqu'elle PART (comme chez le vrai client, qui n'envoie rien avant « await »).
  function settle(call: Call) {
    calls.push(call);
    const outcome = next(`${call.table}.${call.op}`);
    return { data: [], count: 0, error: null, ...(outcome ?? {}) };
  }

  function builder(call: Call) {
    const filter =
      (name: string) =>
      (...values: unknown[]) => {
        call.filters.push([name, ...values]);
        return chain;
      };
    const chain: Record<string, unknown> = {
      eq: filter('eq'),
      in: filter('in'),
      gte: filter('gte'),
      lt: filter('lt'),
      or: filter('or'),
      is: filter('is'),
      not: filter('not'),
      limit: filter('limit'),
      order: () => chain,
      select: (columns?: string) => {
        if (columns !== undefined) call.columns = columns;
        return chain;
      },
      range: (from: number, to: number) => {
        call.range = [from, to];
        return chain;
      },
      maybeSingle: async () => settle(call),
      single: async () => settle(call),
      then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) =>
        Promise.resolve(settle(call)).then(resolve, reject),
    };
    return chain;
  }

  const client = {
    rpc: async (name: string, args?: Record<string, unknown>) => {
      rpcs.push({ name, args });
      return { data: null, error: null, ...(next(`rpc.${name}`) ?? {}) };
    },
    from: (table: string) => ({
      select: (columns?: string) =>
        builder({ table, op: 'select', filters: [], ...(columns ? { columns } : {}) }),
      insert: (payload: unknown) => builder({ table, op: 'insert', payload, filters: [] }),
      update: (payload: unknown) => builder({ table, op: 'update', payload, filters: [] }),
      delete: () => builder({ table, op: 'delete', filters: [] }),
    }),
  };

  return {
    client,
    calls,
    rpcs,
    /** Résultats rendus, dans l'ordre, aux requêtes « table.opération » (le dernier est répété). */
    answer(key: string, ...results: Outcome[]) {
      outcomes[key] = results;
    },
    to: (table: string, op: Call['op']) =>
      calls.filter((call) => call.table === table && call.op === op),
  };
}
