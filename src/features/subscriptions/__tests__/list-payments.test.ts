import { beforeEach, describe, expect, it, vi } from 'vitest';

// Historique des paiements (prompt 26) : la lecture part des restaurants de la personne connectée. Sans ce filtre, la base
// examinait TOUS les paiements de la plateforme en appliquant la règle d'accès ligne par ligne (4,5 secondes pour 200 000
// paiements, au-delà du délai maximal vers 400 000) : docs/performance.md.

vi.mock('server-only', () => ({}));

type Call = { table: string; method: string; args: unknown[] };
const calls: Call[] = [];
let restaurants: { id: string }[] = [];

/** Faux client : chaque appel est noté ; la requête se résout comme celle de Supabase. */
const supabase = {
  from(table: string) {
    const query = new Proxy(
      {},
      {
        get: (_target, method: string) => {
          if (method === 'then') {
            const data = table === 'restaurants' ? restaurants : [];
            return (resolve: (value: unknown) => void) => resolve({ data, error: null });
          }
          return (...args: unknown[]) => {
            calls.push({ table, method, args });
            return query;
          };
        },
      },
    );
    return query;
  },
};

vi.mock('@/lib/security/page-guard', () => ({
  requireUserOrRedirect: async () => ({ supabase, userId: 'personne-1' }),
}));

const { listOwnerPayments, PAYMENT_HISTORY_LIMIT } = await import('../queries/list-payments');

const argsOf = (table: string, method: string) =>
  calls.filter((call) => call.table === table && call.method === method).map((call) => call.args);

beforeEach(() => {
  calls.length = 0;
});

describe('listOwnerPayments', () => {
  it('ne lit que les paiements des restaurants de la personne, les plus récents d’abord', async () => {
    restaurants = [{ id: 'r1' }, { id: 'r2' }];
    await expect(listOwnerPayments('fr')).resolves.toEqual([]);
    expect(argsOf('restaurants', 'eq')).toEqual([['owner_id', 'personne-1']]);
    expect(argsOf('payments', 'in')).toEqual([['restaurant_id', ['r1', 'r2']]]);
    expect(argsOf('payments', 'order')).toEqual([['initiated_at', { ascending: false }]]);
    expect(argsOf('payments', 'limit')).toEqual([[PAYMENT_HISTORY_LIMIT]]);
  });

  it('ne lit aucun paiement quand la personne n’a pas de restaurant', async () => {
    restaurants = [];
    await expect(listOwnerPayments('fr')).resolves.toEqual([]);
    expect(calls.filter((call) => call.table === 'payments')).toEqual([]);
  });
});
