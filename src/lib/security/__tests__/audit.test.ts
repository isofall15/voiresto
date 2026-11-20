import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '../logger';

vi.mock('server-only', () => ({}));

const insert =
  vi.fn<(row: Record<string, unknown>) => Promise<{ error: { code: string } | null }>>();
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) => insert({ table, ...row }),
    }),
  }),
}));

const { auditLog } = await import('../audit');

const ACTOR = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';
const RESOURCE = '4b7e9a31-5c2d-4e6f-9a8b-1c3d5e7f9a0b';
const IP_HASH = 'a'.repeat(64);

let logged: LogEntry[];

beforeEach(() => {
  insert.mockReset();
  insert.mockResolvedValue({ error: null });
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

describe('auditLog : écriture dans audit_logs par le serveur', () => {
  it('écrit une entrée complète dans la table audit_logs', async () => {
    const stored = await auditLog({
      action: 'restaurant.suspend',
      resourceType: 'restaurant',
      resourceId: RESOURCE,
      outcome: 'success',
      actorId: ACTOR,
      actorRole: 'admin',
      requestId: 'req_1',
      ipHash: IP_HASH,
      before: { status: 'active' },
      after: { status: 'suspended' },
    });

    expect(stored).toBe(true);
    expect(insert).toHaveBeenCalledOnce();
    expect(insert.mock.calls[0]?.[0]).toMatchObject({
      table: 'audit_logs',
      action: 'restaurant.suspend',
      resource_type: 'restaurant',
      resource_id: RESOURCE,
      outcome: 'success',
      actor_id: ACTOR,
      actor_role: 'admin',
      request_id: 'req_1',
      ip_hash: IP_HASH,
      before_state: { status: 'active' },
      after_state: { status: 'suspended' },
    });
  });

  it('applique les valeurs par défaut : résultat « success », champs absents nuls', async () => {
    await auditLog({ action: 'role.grant', resourceType: 'user_role' });

    expect(insert.mock.calls[0]?.[0]).toMatchObject({
      outcome: 'success',
      resource_id: null,
      actor_id: null,
      actor_role: null,
      request_id: null,
      ip_hash: null,
      before_state: null,
      after_state: null,
    });
  });

  it('n’écrit jamais de donnée personnelle en clair dans les états', async () => {
    await auditLog({
      action: 'profile.update',
      resourceType: 'profile',
      before: {
        email: 'awa@exemple.sn',
        phone: '+221771234567',
        fullName: 'Awa',
        note: 'écrire à awa@exemple.sn',
      },
      after: {
        password: 'MotDePasse-Secret',
        latitude: 14.6928,
        longitude: -17.4467,
        token: 'abc',
      },
    });

    const row = insert.mock.calls[0]?.[0] as { before_state: unknown; after_state: unknown };
    const serialized = JSON.stringify(row);
    for (const secret of [
      'awa@exemple.sn',
      '+221771234567',
      'MotDePasse-Secret',
      '14.6928',
      '-17.4467',
      '"abc"',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(row.before_state).toMatchObject({
      email: '[expurgé]',
      phone: '[expurgé]',
      fullName: 'Awa',
    });
  });

  it('remplace un état trop volumineux par un marqueur plutôt que d’échouer', async () => {
    const huge = Object.fromEntries(
      Array.from({ length: 400 }, (_, index) => [`champ${index}`, 'x'.repeat(100)]),
    );

    await auditLog({ action: 'settings.update', resourceType: 'setting', after: huge });

    expect((insert.mock.calls[0]?.[0] as { after_state: unknown }).after_state).toEqual({
      tronque: true,
    });
  });

  it.each([
    ['action sans point', { action: 'suspend', resourceType: 'restaurant' }],
    ['action en majuscules', { action: 'Restaurant.Suspend', resourceType: 'restaurant' }],
    ['action avec espace', { action: 'restaurant. suspend', resourceType: 'restaurant' }],
    ['type de ressource invalide', { action: 'restaurant.suspend', resourceType: 'Restaurant!' }],
    [
      'identifiant de ressource invalide',
      { action: 'restaurant.suspend', resourceType: 'restaurant', resourceId: '12' },
    ],
    [
      'empreinte d’adresse invalide',
      { action: 'restaurant.suspend', resourceType: 'restaurant', ipHash: '41.82.10.5' },
    ],
    [
      'adresse IP à la place de l’empreinte',
      {
        action: 'restaurant.suspend',
        resourceType: 'restaurant',
        ipHash: '41.82.10.5'.padEnd(64, '0'),
      },
    ],
    [
      'résultat inconnu',
      { action: 'restaurant.suspend', resourceType: 'restaurant', outcome: 'peut-etre' },
    ],
    [
      'rôle inconnu',
      { action: 'restaurant.suspend', resourceType: 'restaurant', actorRole: 'root' },
    ],
  ])('refuse une entrée invalide : %s (erreur de programmation)', async (_label, entry) => {
    await expect(auditLog(entry as never)).rejects.toThrow();
    expect(insert).not.toHaveBeenCalled();
  });

  it('réessaie une fois puis journalise l’échec sans le taire, et retourne false', async () => {
    insert.mockResolvedValue({ error: { code: '08006' } });

    const stored = await auditLog({
      action: 'role.grant',
      resourceType: 'user_role',
      requestId: 'req_9',
    });

    expect(stored).toBe(false);
    expect(insert).toHaveBeenCalledTimes(2);
    const failures = logged.filter((entry) => entry.event === 'audit_write_failed');
    expect(failures).toHaveLength(2);
    expect(failures[0]).toMatchObject({
      level: 'error',
      action: 'role.grant',
      sqlState: '08006',
      requestId: 'req_9',
    });
  });

  it('réussit à la seconde tentative après un échec passager', async () => {
    insert
      .mockResolvedValueOnce({ error: { code: '57014' } })
      .mockResolvedValueOnce({ error: null });

    expect(await auditLog({ action: 'role.grant', resourceType: 'user_role' })).toBe(true);
    expect(insert).toHaveBeenCalledTimes(2);
  });
});
