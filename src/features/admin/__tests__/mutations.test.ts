import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError } from '@/lib/security/errors';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import { fakeDb } from './fake-db';

vi.mock('server-only', () => ({}));

const ADMIN_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const TARGET_ID = '8f1c2a52-6b1f-4f0e-9d0c-6f4a0b1d2c3e';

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

const requirePermission = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser: vi.fn(),
  requireRole: vi.fn(),
  requirePermission,
  assertRestaurantOwnership: vi.fn(),
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const { setUserActiveAction } = await import('../users/actions/set-user-active');
const { setUserRoleAction } = await import('../roles/actions/set-user-role');
const { setUserPermissionsAction } = await import('../roles/actions/set-user-permissions');

let db: ReturnType<typeof fakeDb>;

beforeEach(() => {
  db = fakeDb();
  limiter = new MemoryRateLimiter();
  auditLog.mockReset().mockResolvedValue(true);
  requirePermission.mockReset().mockImplementation(async () => ({
    userId: ADMIN_ID,
    roles: ['superadmin'],
    supabase: db.client,
  }));
});

const audited = () => auditLog.mock.calls.map(([entry]) => [entry.action, entry.outcome]);
const code = (result: { ok: boolean; error?: { code: string } }) =>
  result.ok ? 'OK' : result.error?.code;

describe('chaque action exige sa permission précise', () => {
  it.each([
    ['suspension', () => setUserActiveAction({ userId: TARGET_ID, active: false }), 'users:suspend'],
    ['rôle', () => setUserRoleAction({ userId: TARGET_ID, role: 'admin', granted: true }), 'roles:manage'],
    ['permissions', () => setUserPermissionsAction({ userId: TARGET_ID, permissions: [] }), 'permissions:grant'],
  ])('%s : « %s » refusée sans la permission, rien n’est écrit, le refus est tracé', async (_name, run, permission) => {
    requirePermission.mockRejectedValue(new ForbiddenError('Permission manquante'));

    expect(code(await run())).toBe('FORBIDDEN');
    expect(requirePermission).toHaveBeenCalledWith(permission);
    expect(db.calls).toEqual([]);
    expect(audited().map(([, outcome]) => outcome)).toEqual(['denied']);
  });
});

describe('suspension et réactivation d’un compte', () => {
  it('écrit seulement « is_active » du compte visé, puis trace', async () => {
    db.answer('profiles.update', { data: [{ id: TARGET_ID }] });

    const result = await setUserActiveAction({ userId: TARGET_ID, active: false });

    expect(result).toEqual({ ok: true, data: { status: 'suspended' } });
    const [update] = db.to('profiles', 'update');
    expect(update?.payload).toEqual({ is_active: false });
    expect(update?.filters).toEqual([['eq', 'id', TARGET_ID]]);
    expect(audited()).toEqual([['admin.user_status', 'success']]);
  });

  it('refuse son propre compte sans toucher la base', async () => {
    const result = await setUserActiveAction({ userId: ADMIN_ID, active: false });

    expect(code(result)).toBe('FORBIDDEN');
    expect(db.calls).toEqual([]);
    expect(audited()).toEqual([['admin.user_status', 'denied']]);
  });

  it('un refus de la base (superadministrateur protégé) est un refus, pas une panne', async () => {
    db.answer('profiles.update', { data: null, error: { code: '42501' } });

    expect(code(await setUserActiveAction({ userId: TARGET_ID, active: false }))).toBe('FORBIDDEN');
  });

  it('compte inexistant : « introuvable »', async () => {
    db.answer('profiles.update', { data: [] });

    expect(code(await setUserActiveAction({ userId: TARGET_ID, active: true }))).toBe('NOT_FOUND');
  });

  it('refuse tout champ inattendu', async () => {
    const result = await setUserActiveAction({ userId: TARGET_ID, active: true, role: 'superadmin' });

    expect(code(result)).toBe('VALIDATION');
    expect(db.calls).toEqual([]);
  });
});

describe('attribution et retrait de rôles', () => {
  it('attribue un rôle au compte visé et trace', async () => {
    const result = await setUserRoleAction({ userId: TARGET_ID, role: 'admin', granted: true });

    expect(result.ok).toBe(true);
    expect(db.to('user_roles', 'insert')[0]?.payload).toEqual({ user_id: TARGET_ID, role: 'admin' });
    expect(audited()).toEqual([['admin.user_role', 'success']]);
  });

  it('un rôle déjà attribué n’est pas une erreur', async () => {
    db.answer('user_roles.insert', { error: { code: '23505' } });

    expect((await setUserRoleAction({ userId: TARGET_ID, role: 'admin', granted: true })).ok).toBe(true);
  });

  it('retirer « admin » retire d’abord ses permissions individuelles', async () => {
    await setUserRoleAction({ userId: TARGET_ID, role: 'admin', granted: false });

    expect(db.calls.map((call) => `${call.table}.${call.op}`)).toEqual([
      'user_permissions.delete',
      'user_roles.delete',
    ]);
    expect(db.to('user_roles', 'delete')[0]?.filters).toEqual([
      ['eq', 'user_id', TARGET_ID],
      ['eq', 'role', 'admin'],
    ]);
  });

  it('le rôle est conservé si le retrait des permissions échoue', async () => {
    db.answer('user_permissions.delete', { error: { code: 'XX000' } });

    expect((await setUserRoleAction({ userId: TARGET_ID, role: 'admin', granted: false })).ok).toBe(false);
    expect(db.to('user_roles', 'delete')).toEqual([]);
  });

  it('le dernier superadministrateur ne se retire pas : refus de la base rendu comme un refus', async () => {
    db.answer('user_roles.delete', { error: { code: '23514' } });

    const result = await setUserRoleAction({ userId: TARGET_ID, role: 'superadmin', granted: false });

    expect(code(result)).toBe('FORBIDDEN');
    expect(audited()).toEqual([['admin.user_role', 'denied']]);
  });

  it('n’attribue jamais « visitor » ni un rôle inventé', async () => {
    for (const role of ['visitor', 'root']) {
      expect(code(await setUserRoleAction({ userId: TARGET_ID, role, granted: true }))).toBe('VALIDATION');
    }
    expect(db.calls).toEqual([]);
  });
});

describe('permissions individuelles', () => {
  beforeEach(() => {
    db.answer('user_roles.select', { data: [{ role: 'admin' }] });
    db.answer('user_permissions.select', { data: [{ permission_code: 'audit:read' }] });
  });

  it('ajoute ce qui manque et retire ce qui n’est plus demandé', async () => {
    const result = await setUserPermissionsAction({ userId: TARGET_ID, permissions: ['users:read'] });

    expect(result.ok).toBe(true);
    expect(db.to('user_permissions', 'insert')[0]?.payload).toEqual([
      { user_id: TARGET_ID, permission_code: 'users:read' },
    ]);
    expect(db.to('user_permissions', 'delete')[0]?.filters).toEqual([
      ['eq', 'user_id', TARGET_ID],
      ['in', 'permission_code', ['audit:read']],
    ]);
    expect(audited()).toEqual([['admin.user_permissions', 'success']]);
  });

  it('refuse un compte qui n’est pas administrateur', async () => {
    db.answer('user_roles.select', { data: [] });

    const result = await setUserPermissionsAction({ userId: TARGET_ID, permissions: ['users:read'] });

    expect(code(result)).toBe('FORBIDDEN');
    expect(db.to('user_permissions', 'insert')).toEqual([]);
    expect(db.to('user_permissions', 'delete')).toEqual([]);
  });

  it('permission réservée refusée par la base : rien d’autre ne change', async () => {
    db.answer('user_permissions.insert', { error: { code: '23514' } });

    const result = await setUserPermissionsAction({ userId: TARGET_ID, permissions: ['roles:manage'] });

    expect(code(result)).toBe('FORBIDDEN');
    expect(db.to('user_permissions', 'delete')).toEqual([]);
  });

  it('refuse un code de permission inconnu', async () => {
    const result = await setUserPermissionsAction({ userId: TARGET_ID, permissions: ['tout:faire'] });

    expect(code(result)).toBe('VALIDATION');
    expect(db.calls).toEqual([]);
  });
});
