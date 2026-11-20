import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/supabase/database.types';
import type { AppRole, PermissionCode } from './permissions';

/**
 * Accès aux données d'autorisation, avec le client Supabase DE L'UTILISATEUR : la RLS (phase 8) ne lui montre que ses
 * propres rôles, ses propres permissions et ses propres restaurants. Aucune clé de service n'intervient : une
 * opération d'un utilisateur ordinaire n'en a jamais besoin (CLAUDE.md, section 5).
 *
 * Ces fonctions reproduisent, côté application, la même règle que les fonctions SQL `private.has_role`,
 * `private.has_permission` et `private.is_restaurant_owner` ; un test d'intégration les compare à la base.
 * Toute erreur de lecture LÈVE : en cas de doute, l'accès est refusé (jamais accordé par défaut).
 */
export type DbClient = SupabaseClient<Database>;

export type Identity = {
  /** Profil actif : un compte suspendu n'a plus aucun rôle ni aucune permission. */
  active: boolean;
  roles: AppRole[];
};

export class IdentityLookupError extends Error {
  constructor(what: string) {
    super(`Lecture des autorisations impossible (${what})`);
    this.name = 'IdentityLookupError';
  }
}

/** Charge l'état du compte et ses rôles (deux lectures en parallèle, limitées à l'utilisateur par la RLS). */
export async function loadIdentity(supabase: DbClient, userId: string): Promise<Identity> {
  const [profile, roles] = await Promise.all([
    supabase.from('profiles').select('is_active').eq('id', userId).maybeSingle(),
    supabase.from('user_roles').select('role').eq('user_id', userId),
  ]);
  if (profile.error) throw new IdentityLookupError('profil');
  if (roles.error) throw new IdentityLookupError('rôles');

  return {
    // Pas de profil : compte inconnu de l'application, donc inactif.
    active: profile.data?.is_active === true,
    roles: roles.data.map((row) => row.role),
  };
}

/**
 * Vrai si l'utilisateur détient la permission :
 *  - le superadministrateur, par `role_permissions` (permissions détenues d'office par son rôle) ;
 *  - l'administrateur, par `user_permissions` (permissions accordées une à une) ;
 *  - jamais un restaurateur ni un compte suspendu.
 * Une permission accordée individuellement à un compte qui n'est pas administrateur est sans effet.
 */
export async function holdsPermission(
  supabase: DbClient,
  userId: string,
  identity: Identity,
  permission: PermissionCode,
): Promise<boolean> {
  if (!identity.active) return false;

  if (identity.roles.includes('superadmin')) {
    const held = await supabase
      .from('role_permissions')
      .select('permission_code')
      .eq('role', 'superadmin')
      .eq('permission_code', permission)
      .maybeSingle();
    if (held.error) throw new IdentityLookupError('permissions du rôle');
    if (held.data) return true;
  }

  if (identity.roles.includes('admin')) {
    const granted = await supabase
      .from('user_permissions')
      .select('permission_code')
      .eq('user_id', userId)
      .eq('permission_code', permission)
      .maybeSingle();
    if (granted.error) throw new IdentityLookupError('permissions individuelles');
    return granted.data !== null;
  }

  return false;
}

/** Vrai si le restaurant existe ET appartient à l'utilisateur (`restaurants.owner_id`). */
export async function ownsRestaurant(
  supabase: DbClient,
  userId: string,
  restaurantId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('restaurants')
    .select('id')
    .eq('id', restaurantId)
    .eq('owner_id', userId)
    .maybeSingle();
  if (error) throw new IdentityLookupError('propriété du restaurant');
  return data !== null;
}
