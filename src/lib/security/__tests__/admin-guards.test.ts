import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, SecondFactorRequiredError, UnauthenticatedError } from '../errors';
import type { AppRole } from '../permissions';
import { startActivity, type SessionActivity } from '../session-activity';
import { USER_ID, account, fakeSupabase, type FakeOptions } from './fake-supabase';

// Gardes d'administration (prompt 20) : compte d'administration, double authentification, permission précise.

vi.mock('server-only', () => ({}));

let current: ReturnType<typeof fakeSupabase>;
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current) }));

let activity: SessionActivity | null;
vi.mock('../session-cookie', () => ({
  readSessionActivity: vi.fn(async () => activity),
  currentSessionMaxAgeSeconds: () => 30 * 24 * 60 * 60,
}));

const { requireAdmin, requirePermission, requireRole } = await import('../guards');

function connect(roles: AppRole[], options: Omit<FakeOptions, 'user' | 'tables'> = {}, permissions: string[] = []) {
  current = fakeSupabase({
    user: { id: USER_ID },
    tables: account({ roles, permissions, rolePermissions: ['roles:manage', 'users:read'] }),
    ...options,
  });
  activity = startActivity(USER_ID, roles, Date.now());
}

afterEach(() => vi.unstubAllEnvs());

describe('requireAdmin', () => {
  it.each([['admin'], ['superadmin']] as const)('accepte un « %s » à deux facteurs', async (role) => {
    connect([role]);

    await expect(requireAdmin()).resolves.toMatchObject({ userId: USER_ID });
  });

  it('refuse un restaurateur, sans lui parler de double authentification', async () => {
    connect(['restaurateur'], { aal: 'aal1' });

    const failure = await requireAdmin().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ForbiddenError);
    expect(failure).not.toBeInstanceOf(SecondFactorRequiredError);
  });

  it('refuse un visiteur', async () => {
    current = fakeSupabase({ user: null });

    await expect(requireAdmin()).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it.each([['admin'], ['superadmin']] as const)('exige le second facteur d’un « %s »', async (role) => {
    connect([role], { aal: 'aal1' });

    await expect(requireAdmin()).rejects.toBeInstanceOf(SecondFactorRequiredError);
  });

  it('refuse quand le niveau d’authentification est illisible', async () => {
    connect(['superadmin'], { claimsError: true });

    await expect(requireAdmin()).rejects.toBeInstanceOf(SecondFactorRequiredError);
  });
});

describe('requireRole et requirePermission : double authentification', () => {
  it('requireRole d’un rôle d’administration l’exige', async () => {
    connect(['superadmin'], { aal: 'aal1' });

    await expect(requireRole('superadmin')).rejects.toBeInstanceOf(SecondFactorRequiredError);
  });

  it('requireRole « restaurateur » ne l’exige pas, même d’un compte aussi administrateur', async () => {
    connect(['restaurateur', 'admin'], { aal: 'aal1' });

    await expect(requireRole('restaurateur')).resolves.toMatchObject({ userId: USER_ID });
  });

  it('requirePermission l’exige AVANT de lire les permissions', async () => {
    connect(['admin'], { aal: 'aal1' }, ['users:read']);

    await expect(requirePermission('users:read')).rejects.toBeInstanceOf(SecondFactorRequiredError);
    expect(current.reads).not.toContain('user_permissions');
  });

  it('avec deux facteurs, la permission précise reste exigée', async () => {
    connect(['admin'], {}, ['users:read']);

    await expect(requirePermission('users:read')).resolves.toMatchObject({ userId: USER_ID });
    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('dispense locale (ADMIN_MFA_DISABLED)', () => {
  it('sur un poste local, un seul facteur suffit ; le compte et la permission restent exigés', async () => {
    vi.stubEnv('ADMIN_MFA_DISABLED', 'true');
    vi.stubEnv('APP_ENV', 'local');
    connect(['admin'], { aal: 'aal1' }, ['users:read']);

    await expect(requireAdmin()).resolves.toMatchObject({ userId: USER_ID });
    await expect(requirePermission('users:read')).resolves.toMatchObject({ userId: USER_ID });
    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('hors du poste local, elle est sans effet', async () => {
    vi.stubEnv('ADMIN_MFA_DISABLED', 'true');
    vi.stubEnv('APP_ENV', 'production');
    connect(['admin'], { aal: 'aal1' });

    await expect(requireAdmin()).rejects.toBeInstanceOf(SecondFactorRequiredError);
  });
});
