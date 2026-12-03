import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError } from '@/lib/security/errors';
import { fakeDb } from '../../__tests__/fake-db';

// Statistiques (prompt 21) : la période demandée, la lecture des agrégats de la base (jamais les lignes) et la mémoire d'une
// minute. L'exactitude des chiffres est éprouvée sur la base (supabase/tests/database/35-admin-management.test.sql).
vi.mock('server-only', () => ({}));

const { getStatistics, clearStatisticsCache, STATISTICS_TTL_MS } = await import('../queries/get-statistics');
const { parsePeriod, defaultPeriod, MAX_PERIOD_DAYS } = await import('../schemas/period');

const NOW = new Date('2026-12-03T10:00:00Z');
const figures = {
  users: { total: 4, suspended: 1 },
  restaurants: { total: 2, by_status: { active: 1, suspended: 1 } },
  visible_restaurants: 1,
  by_country: [{ iso2: 'SN', names: { fr: 'Sénégal' }, total: 2, by_status: { active: 1, suspended: 1 } }],
  subscriptions: { active: 1 },
  revenue: [
    { month: '2026-11', currency_code: 'XOF', decimals: 0, payments: 1, gross_minor: 3000, refunded_minor: 0 },
  ],
};
const period = { from: '2026-01-01', to: '2026-12-03' };

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  clearStatisticsCache();
  db.answer('rpc.admin_statistics', { data: figures });
});

describe('période', () => {
  it('par défaut : les douze derniers mois, mois courant compris', () => {
    expect(defaultPeriod(NOW)).toEqual({ from: '2026-01-01', to: '2026-12-03' });
    expect(parsePeriod({}, NOW)).toEqual(defaultPeriod(NOW));
  });

  it('garde une période valable', () => {
    expect(parsePeriod({ from: '2026-10-01', to: '2026-10-31' }, NOW)).toEqual({
      from: '2026-10-01',
      to: '2026-10-31',
    });
  });

  it.each([
    ['bornes inversées', { from: '2026-10-31', to: '2026-10-01' }],
    ['trop longue', { from: '2000-01-01', to: '2026-10-01' }],
    ['dates invalides', { from: '2026-02-30', to: 'demain' }],
  ])('%s : période par défaut', (_name, params) => {
    expect(parsePeriod(params, NOW)).toEqual(defaultPeriod(NOW));
    expect(MAX_PERIOD_DAYS).toBe(1100);
  });
});

describe('lecture des chiffres', () => {
  it('passe par la fonction d’agrégats, sans lire aucune table', async () => {
    const result = await getStatistics(db.client as never, period, 0);

    expect(result).toEqual(figures);
    expect(db.rpcs).toEqual([{ name: 'admin_statistics', args: { p_from: period.from, p_to: period.to } }]);
    expect(db.calls).toEqual([]);
  });

  it('garde les chiffres une minute, par période', async () => {
    await getStatistics(db.client as never, period, 0);
    await getStatistics(db.client as never, period, STATISTICS_TTL_MS - 1);
    expect(db.rpcs).toHaveLength(1);

    await getStatistics(db.client as never, period, STATISTICS_TTL_MS);
    await getStatistics(db.client as never, { ...period, from: '2026-02-01' }, STATISTICS_TTL_MS);
    expect(db.rpcs).toHaveLength(3);
    expect(STATISTICS_TTL_MS).toBe(60_000);
  });

  it('un refus de la base est un refus, et n’est jamais gardé', async () => {
    db.answer('rpc.admin_statistics', { error: { code: '42501' } }, { data: figures });

    await expect(getStatistics(db.client as never, period, 0)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getStatistics(db.client as never, period, 1)).resolves.toEqual(figures);
  });

  it('une réponse inattendue n’est pas affichée', async () => {
    db.answer('rpc.admin_statistics', { data: { users: { total: -1, suspended: 0 } } });

    await expect(getStatistics(db.client as never, period, 0)).rejects.toThrow();
  });
});
