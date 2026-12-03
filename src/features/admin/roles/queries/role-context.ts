import 'server-only';
import type { DbClient } from '@/lib/security/identity';
import type { PermissionCode } from '@/lib/security/permissions';

/** Permissions qu'un administrateur peut recevoir : le catalogue sans les permissions réservées. */
export async function listGrantablePermissions(supabase: DbClient): Promise<PermissionCode[]> {
  const { data, error } = await supabase
    .from('permissions')
    .select('code')
    .eq('is_reserved', false)
    .order('code');
  if (error) throw new Error(`Catalogue des permissions illisible (code ${error.code})`);
  return data.map((row) => row.code as PermissionCode);
}

/** Vrai s'il ne reste qu'un superadministrateur : son rôle ne peut pas être retiré (la base le refuse aussi). */
export async function isOnlySuperadmin(supabase: DbClient): Promise<boolean> {
  const { count, error } = await supabase
    .from('user_roles')
    .select('user_id', { count: 'exact', head: true })
    .eq('role', 'superadmin');
  if (error) throw new Error(`Superadministrateurs illisibles (code ${error.code})`);
  return (count ?? 0) <= 1;
}
