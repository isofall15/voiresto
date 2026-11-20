import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError, NotFoundError, UnauthenticatedError } from '../errors';
import { IdentityLookupError } from '../identity';
import {
  OTHER_ID,
  RESTAURANT_ID,
  USER_ID,
  account,
  fakeSupabase,
  type FakeOptions,
} from './fake-supabase';

vi.mock('server-only', () => ({}));

let current: ReturnType<typeof fakeSupabase>;
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(async () => current) }));

const {
  assertRestaurantOwnership,
  requirePermission,
  requireRestaurantOwnership,
  requireRole,
  requireUser,
} = await import('../guards');

function connect(options: FakeOptions) {
  current = fakeSupabase(options);
}

beforeEach(() => {
  connect({});
});

describe('requireUser', () => {
  it('lève UnauthenticatedError sans session', async () => {
    connect({ user: null });

    await expect(requireUser()).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('lève UnauthenticatedError quand auth.getUser() échoue (jeton invalide)', async () => {
    connect({ authError: true });

    await expect(requireUser()).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('lève ForbiddenError pour un compte suspendu', async () => {
    connect({ user: { id: USER_ID }, tables: account({ active: false, roles: ['restaurateur'] }) });

    await expect(requireUser()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('lève ForbiddenError pour un compte sans profil', async () => {
    connect({ user: { id: USER_ID }, tables: { profiles: [], user_roles: [] } });

    await expect(requireUser()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('retourne l’identité, les rôles et le client de l’utilisateur', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });

    const context = await requireUser();
    expect(context.userId).toBe(USER_ID);
    expect(context.roles).toEqual(['restaurateur']);
    expect(context.supabase).toBe(current);
  });

  it('une erreur de lecture des autorisations n’accorde jamais l’accès', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ roles: ['admin'] }),
      failingTables: ['user_roles'],
    });

    await expect(requireUser()).rejects.toBeInstanceOf(IdentityLookupError);
  });
});

describe('requireRole', () => {
  it('refuse un utilisateur non connecté', async () => {
    connect({ user: null });

    await expect(requireRole('admin')).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('refuse un mauvais rôle', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });

    await expect(requireRole('admin')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('le superadministrateur n’est pas « administrateur » (rôle exact)', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['superadmin'] }) });

    await expect(requireRole('admin')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('accepte le bon rôle, même parmi plusieurs', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur', 'admin'] }) });

    expect((await requireRole('admin')).userId).toBe(USER_ID);
  });

  it('refuse un compte suspendu même s’il a le rôle', async () => {
    connect({ user: { id: USER_ID }, tables: account({ active: false, roles: ['admin'] }) });

    await expect(requireRole('admin')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('requirePermission', () => {
  it('refuse un utilisateur non connecté', async () => {
    connect({ user: null });

    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(UnauthenticatedError);
  });

  it('refuse un restaurateur', async () => {
    connect({ user: { id: USER_ID }, tables: account({ roles: ['restaurateur'] }) });

    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuse un administrateur sans cette permission', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ roles: ['admin'], permissions: ['users:read'] }),
    });

    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('accepte un administrateur qui la détient', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ roles: ['admin'], permissions: ['audit:read'] }),
    });

    expect((await requirePermission('audit:read')).userId).toBe(USER_ID);
  });

  it('accepte le superadministrateur pour une permission de son rôle', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ roles: ['superadmin'], rolePermissions: ['roles:manage'] }),
    });

    expect((await requirePermission('roles:manage')).userId).toBe(USER_ID);
  });

  it('refuse un administrateur suspendu', async () => {
    connect({
      user: { id: USER_ID },
      tables: account({ active: false, roles: ['admin'], permissions: ['audit:read'] }),
    });

    await expect(requirePermission('audit:read')).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('requireRestaurantOwnership', () => {
  const owned = { restaurants: [{ id: RESTAURANT_ID, owner_id: USER_ID }] };

  it('refuse un utilisateur non connecté', async () => {
    connect({ user: null });

    await expect(requireRestaurantOwnership(RESTAURANT_ID)).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });

  it('accepte le propriétaire', async () => {
    connect({
      user: { id: USER_ID },
      tables: { ...account({ roles: ['restaurateur'] }), ...owned },
    });

    const context = await requireRestaurantOwnership(RESTAURANT_ID);
    expect(context).toMatchObject({ userId: USER_ID, restaurantId: RESTAURANT_ID });
  });

  it('répond « introuvable » pour le restaurant d’un autre (indiscernable d’un restaurant inexistant)', async () => {
    connect({
      user: { id: OTHER_ID },
      tables: { ...account({ id: OTHER_ID, roles: ['restaurateur'] }), ...owned },
    });

    await expect(requireRestaurantOwnership(RESTAURANT_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('répond « introuvable » pour un restaurant inexistant', async () => {
    connect({
      user: { id: USER_ID },
      tables: { ...account({ roles: ['restaurateur'] }), restaurants: [] },
    });

    await expect(requireRestaurantOwnership(RESTAURANT_ID)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuse un identifiant mal formé sans interroger la base', async () => {
    connect({
      user: { id: USER_ID },
      tables: { ...account({ roles: ['restaurateur'] }), ...owned },
    });
    const context = await requireUser();
    current.reads.length = 0;

    for (const bad of [
      '',
      'abc',
      '1; drop table restaurants',
      `${RESTAURANT_ID}x`,
      '../etc/passwd',
    ]) {
      await expect(assertRestaurantOwnership(context, bad)).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(current.reads).toEqual([]);
  });

  it('refuse un compte suspendu propriétaire', async () => {
    connect({
      user: { id: USER_ID },
      tables: { ...account({ active: false, roles: ['restaurateur'] }), ...owned },
    });

    await expect(requireRestaurantOwnership(RESTAURANT_ID)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
