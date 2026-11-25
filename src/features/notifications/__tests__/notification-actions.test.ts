import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthenticatedError } from '@/lib/security/errors';
import { MemoryRateLimiter, RATE_LIMIT_RULES, type RateLimiter } from '@/lib/security/rate-limit';

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const NOTIFICATION_ID = '74000000-0000-4000-8000-000000000001';

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

const requireUser = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser,
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership: vi.fn(),
}));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn() }));

const countUnreadNotifications = vi.fn();
vi.mock('../queries/notifications', () => ({ countUnreadNotifications }));

/** Constructeur de requête de test : consigne chaque appel de méthode, se termine par un résultat configurable. */
function queryBuilder(result: { data: unknown[] | null; error: { code: string } | null }) {
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['update', 'eq', 'is', 'select']) {
    builder[method] = (...args: unknown[]) => {
      calls.push([method, args]);
      return builder;
    };
  }
  builder.then = (resolve: (value: unknown) => unknown) => resolve(result);
  return { builder, calls };
}

let current = queryBuilder({ data: [], error: null });
const supabase = { from: vi.fn(() => current.builder) };

const { markNotificationReadAction, markAllNotificationsReadAction, unreadCountAction } =
  await import('../actions/notifications');

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  supabase.from.mockClear();
  current = queryBuilder({ data: [{ id: NOTIFICATION_ID }], error: null });
  requireUser.mockReset().mockResolvedValue({ userId: USER_ID, roles: ['restaurateur'], supabase });
  countUnreadNotifications.mockReset().mockResolvedValue(4);
});

describe('markNotificationReadAction', () => {
  it('marque UNE notification du canal « in_app », de l’utilisateur connecté, encore non lue', async () => {
    const result = await markNotificationReadAction({ id: NOTIFICATION_ID });
    expect(result).toEqual({ ok: true, data: { updated: 1 } });
    expect(supabase.from).toHaveBeenCalledWith('notifications');
    const calls = current.calls;
    expect(calls.find(([method]) => method === 'update')?.[1][0]).toEqual({
      read_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    // L'identifiant du propriétaire est celui de la SESSION, jamais une valeur du navigateur.
    expect(calls).toContainEqual(['eq', ['user_id', USER_ID]]);
    expect(calls).toContainEqual(['eq', ['id', NOTIFICATION_ID]]);
    expect(calls).toContainEqual(['eq', ['channel', 'in_app']]);
    expect(calls).toContainEqual(['is', ['read_at', null]]);
  });

  it('ne modifie QUE read_at : aucune autre colonne n’est envoyée', async () => {
    await markNotificationReadAction({ id: NOTIFICATION_ID });
    const payload = current.calls.find(([method]) => method === 'update')?.[1][0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(payload)).toEqual(['read_at']);
  });

  it('une notification d’un autre utilisateur (ou déjà lue) ne change rien : « updated: 0 », sans erreur', async () => {
    current = queryBuilder({ data: [], error: null });
    expect(await markNotificationReadAction({ id: NOTIFICATION_ID })).toEqual({
      ok: true,
      data: { updated: 0 },
    });
  });

  it('refuse un champ en plus (schéma strict) et un identifiant qui n’est pas un UUID', async () => {
    const withUser = await markNotificationReadAction({ id: NOTIFICATION_ID, user_id: 'autre' });
    expect(withUser.ok).toBe(false);
    const withRead = await markNotificationReadAction({ id: NOTIFICATION_ID, read_at: null });
    expect(withRead.ok).toBe(false);
    const bad = await markNotificationReadAction({ id: "1' or '1'='1" });
    expect(bad.ok).toBe(false);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('refuse un visiteur sans session', async () => {
    requireUser.mockRejectedValue(new UnauthenticatedError());
    const result = await markNotificationReadAction({ id: NOTIFICATION_ID });
    expect(result).toMatchObject({ ok: false, error: { code: 'UNAUTHENTICATED' } });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('une erreur de la base devient une réponse générique, sans détail', async () => {
    current = queryBuilder({ data: null, error: { code: '57014' } });
    const result = await markNotificationReadAction({ id: NOTIFICATION_ID });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('57014');
  });
});

describe('markAllNotificationsReadAction', () => {
  it('marque toutes les notifications non lues de l’utilisateur, et seulement les siennes', async () => {
    current = queryBuilder({ data: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], error: null });
    expect(await markAllNotificationsReadAction({})).toEqual({ ok: true, data: { updated: 3 } });
    expect(current.calls).toContainEqual(['eq', ['user_id', USER_ID]]);
    expect(current.calls).toContainEqual(['eq', ['channel', 'in_app']]);
    expect(current.calls).toContainEqual(['is', ['read_at', null]]);
  });

  it('refuse toute entrée : l’objet doit être vide', async () => {
    const result = await markAllNotificationsReadAction({ userId: 'autre' });
    expect(result.ok).toBe(false);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it('est limitée en débit (écriture ordinaire) : la 61e demande de la minute est refusée', async () => {
    const results = [];
    for (let i = 0; i < RATE_LIMIT_RULES.write.limit + 1; i += 1) {
      results.push(await markAllNotificationsReadAction({}));
    }
    expect(results.at(-1)).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
  });
});

describe('unreadCountAction', () => {
  it('renvoie le nombre de notifications non lues de l’utilisateur connecté', async () => {
    expect(await unreadCountAction({})).toEqual({ ok: true, data: { count: 4 } });
    expect(countUnreadNotifications).toHaveBeenCalledWith(supabase, USER_ID);
  });

  it('refuse un visiteur sans session', async () => {
    requireUser.mockRejectedValue(new UnauthenticatedError());
    expect(await unreadCountAction({})).toMatchObject({
      ok: false,
      error: { code: 'UNAUTHENTICATED' },
    });
    expect(countUnreadNotifications).not.toHaveBeenCalled();
  });

  it('a sa propre limite de débit, ouverte en cas de panne du limiteur (le compteur est une commodité)', () => {
    expect(RATE_LIMIT_RULES.notificationsPoll.failureMode).toBe('open');
    expect(RATE_LIMIT_RULES.notificationsPoll.limit).toBeGreaterThanOrEqual(10);
  });
});
