import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { countUnreadNotifications, listNotifications } = await import('../queries/notifications');

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';

function queryBuilder(result: Record<string, unknown>) {
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'is', 'order', 'limit']) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, args]);
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => unknown) => resolve(result);
  return { client: { from: vi.fn(() => builder) } as never, calls };
}

const row = (overrides: Record<string, unknown> = {}) => ({
  id: '74000000-0000-4000-8000-000000000001',
  type: 'subscription_expiring',
  payload: { days: 3, expires_at: '2026-12-03T10:30:00.000Z' },
  read_at: null,
  created_at: '2026-11-30T03:00:00.000Z',
  restaurant_id: '75000000-0000-4000-8000-000000000001',
  restaurants: { name: 'Chez Awa' },
  ...overrides,
});

describe('listNotifications', () => {
  it('lit les notifications DE L’UTILISATEUR du canal « in_app », les plus récentes d’abord, au plus cinquante', async () => {
    const { client, calls } = queryBuilder({ data: [row()], error: null });
    await listNotifications(client, USER_ID);
    expect(calls).toContainEqual(['eq', ['user_id', USER_ID]]);
    expect(calls).toContainEqual(['eq', ['channel', 'in_app']]);
    expect(calls).toContainEqual(['order', ['created_at', { ascending: false }]]);
    expect(calls).toContainEqual(['limit', [50]]);
  });

  it('traduit une ligne en notification d’interface (nom du restaurant, jours, échéance, lu ou non)', async () => {
    const { client } = queryBuilder({
      data: [
        row(),
        row({
          id: 'autre',
          read_at: '2026-12-01T08:00:00.000Z',
          restaurants: [{ name: 'Le Baobab' }],
        }),
      ],
      error: null,
    });
    const items = await listNotifications(client, USER_ID);
    expect(items[0]).toEqual({
      id: '74000000-0000-4000-8000-000000000001',
      type: 'subscription_expiring',
      restaurantName: 'Chez Awa',
      restaurantId: '75000000-0000-4000-8000-000000000001',
      days: 3,
      expiresAt: '2026-12-03T10:30:00.000Z',
      readAt: null,
      createdAt: '2026-11-30T03:00:00.000Z',
    });
    expect(items[1]).toMatchObject({
      restaurantName: 'Le Baobab',
      readAt: '2026-12-01T08:00:00.000Z',
    });
  });

  it('un restaurant illisible ou une charge utile inattendue donnent des valeurs vides, jamais une erreur', async () => {
    const { client } = queryBuilder({
      data: [
        row({ restaurants: null, payload: 'texte' }),
        row({ payload: { days: 'trois', expires_at: 'pas une date' } }),
        row({ payload: { days: 2.5 } }),
      ],
      error: null,
    });
    const items = await listNotifications(client, USER_ID);
    for (const item of items) {
      expect(item).toMatchObject({ days: null, expiresAt: null });
    }
    expect(items[0]?.restaurantName).toBeNull();
  });

  it('lève une erreur SANS détail de la base quand la lecture échoue', async () => {
    const { client } = queryBuilder({
      data: null,
      error: { code: '57014', message: 'détail à ne pas exposer' },
    });
    await expect(listNotifications(client, USER_ID)).rejects.toThrow('code 57014');
    await expect(listNotifications(client, USER_ID)).rejects.not.toThrow('détail');
  });
});

describe('countUnreadNotifications', () => {
  it('compte, sans rapatrier les lignes, les notifications non lues de l’utilisateur (canal « in_app »)', async () => {
    const { client, calls } = queryBuilder({ count: 7, error: null });
    expect(await countUnreadNotifications(client, USER_ID)).toBe(7);
    expect(calls).toContainEqual(['select', ['id', { count: 'exact', head: true }]]);
    expect(calls).toContainEqual(['eq', ['user_id', USER_ID]]);
    expect(calls).toContainEqual(['eq', ['channel', 'in_app']]);
    expect(calls).toContainEqual(['is', ['read_at', null]]);
  });

  it('un compte absent vaut zéro ; une erreur de la base lève une erreur générique', async () => {
    expect(
      await countUnreadNotifications(queryBuilder({ count: null, error: null }).client, USER_ID),
    ).toBe(0);
    await expect(
      countUnreadNotifications(
        queryBuilder({ count: null, error: { code: '42501' } }).client,
        USER_ID,
      ),
    ).rejects.toThrow('code 42501');
  });
});
