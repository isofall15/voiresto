import { describe, expect, it } from 'vitest';
import { IdentityLookupError, holdsPermission, loadIdentity, ownsRestaurant } from '../identity';
import { OTHER_ID, RESTAURANT_ID, USER_ID, account, fakeSupabase } from './fake-supabase';

describe('loadIdentity', () => {
  it('lit l’état du compte et ses rôles', async () => {
    const supabase = fakeSupabase({ tables: account({ roles: ['restaurateur', 'admin'] }) });

    expect(await loadIdentity(supabase, USER_ID)).toEqual({
      active: true,
      roles: ['restaurateur', 'admin'],
    });
  });

  it('un compte suspendu est inactif', async () => {
    const supabase = fakeSupabase({ tables: account({ active: false, roles: ['admin'] }) });

    expect((await loadIdentity(supabase, USER_ID)).active).toBe(false);
  });

  it('un compte sans profil est inactif et sans rôle', async () => {
    const supabase = fakeSupabase({ tables: { profiles: [], user_roles: [] } });

    expect(await loadIdentity(supabase, USER_ID)).toEqual({ active: false, roles: [] });
  });

  it('ne lit que les lignes de cet utilisateur', async () => {
    const supabase = fakeSupabase({
      tables: {
        profiles: [{ id: OTHER_ID, is_active: true }],
        user_roles: [{ user_id: OTHER_ID, role: 'superadmin' }],
      },
    });

    expect(await loadIdentity(supabase, USER_ID)).toEqual({ active: false, roles: [] });
  });

  it.each(['profiles', 'user_roles'])(
    'lève si la lecture de %s échoue (jamais d’accès par défaut)',
    async (table) => {
      const supabase = fakeSupabase({
        tables: account({ roles: ['admin'] }),
        failingTables: [table],
      });

      await expect(loadIdentity(supabase, USER_ID)).rejects.toBeInstanceOf(IdentityLookupError);
    },
  );
});

describe('holdsPermission', () => {
  it('le superadministrateur détient les permissions listées dans role_permissions', async () => {
    const supabase = fakeSupabase({
      tables: account({ roles: ['superadmin'], rolePermissions: ['audit:read'] }),
    });
    const identity = { active: true, roles: ['superadmin' as const] };

    expect(await holdsPermission(supabase, USER_ID, identity, 'audit:read')).toBe(true);
    expect(await holdsPermission(supabase, USER_ID, identity, 'roles:manage')).toBe(false);
  });

  it('l’administrateur ne détient que ses permissions individuelles', async () => {
    const supabase = fakeSupabase({
      tables: account({ roles: ['admin'], permissions: ['users:read'] }),
    });
    const identity = { active: true, roles: ['admin' as const] };

    expect(await holdsPermission(supabase, USER_ID, identity, 'users:read')).toBe(true);
    expect(await holdsPermission(supabase, USER_ID, identity, 'users:suspend')).toBe(false);
  });

  it('une permission accordée à un compte qui n’est pas administrateur est sans effet', async () => {
    const supabase = fakeSupabase({
      tables: account({ roles: ['restaurateur'], permissions: ['users:read'] }),
    });
    const identity = { active: true, roles: ['restaurateur' as const] };

    expect(await holdsPermission(supabase, USER_ID, identity, 'users:read')).toBe(false);
    // Aucune lecture inutile pour un restaurateur.
    expect(supabase.reads).toEqual([]);
  });

  it('un compte suspendu ne détient rien, même superadministrateur', async () => {
    const supabase = fakeSupabase({
      tables: account({ active: false, roles: ['superadmin'], rolePermissions: ['audit:read'] }),
    });

    expect(
      await holdsPermission(
        supabase,
        USER_ID,
        { active: false, roles: ['superadmin'] },
        'audit:read',
      ),
    ).toBe(false);
    expect(supabase.reads).toEqual([]);
  });

  it('une permission d’un autre administrateur ne compte pas', async () => {
    const supabase = fakeSupabase({
      tables: { user_permissions: [{ user_id: OTHER_ID, permission_code: 'users:read' }] },
    });

    expect(
      await holdsPermission(supabase, USER_ID, { active: true, roles: ['admin'] }, 'users:read'),
    ).toBe(false);
  });

  it.each(['role_permissions', 'user_permissions'])(
    'lève si la lecture de %s échoue',
    async (table) => {
      const supabase = fakeSupabase({
        tables: account({ roles: ['superadmin', 'admin'] }),
        failingTables: [table],
      });

      await expect(
        holdsPermission(
          supabase,
          USER_ID,
          { active: true, roles: ['superadmin', 'admin'] },
          'audit:read',
        ),
      ).rejects.toBeInstanceOf(IdentityLookupError);
    },
  );
});

describe('ownsRestaurant', () => {
  const tables = { restaurants: [{ id: RESTAURANT_ID, owner_id: USER_ID }] };

  it('vrai pour le propriétaire', async () => {
    expect(await ownsRestaurant(fakeSupabase({ tables }), USER_ID, RESTAURANT_ID)).toBe(true);
  });

  it('faux pour un autre utilisateur et pour un restaurant inexistant', async () => {
    expect(await ownsRestaurant(fakeSupabase({ tables }), OTHER_ID, RESTAURANT_ID)).toBe(false);
    expect(await ownsRestaurant(fakeSupabase({ tables }), USER_ID, OTHER_ID)).toBe(false);
  });

  it('lève si la lecture échoue', async () => {
    const supabase = fakeSupabase({ tables, failingTables: ['restaurants'] });

    await expect(ownsRestaurant(supabase, USER_ID, RESTAURANT_ID)).rejects.toBeInstanceOf(
      IdentityLookupError,
    );
  });
});
