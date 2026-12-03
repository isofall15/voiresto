import 'server-only';
import { z } from 'zod';
import type { DbClient } from '@/lib/security/identity';
import type { PermissionCode } from '@/lib/security/permissions';
import type { UserDetail } from '../types/user';
import { toSummary } from './list-users';

/**
 * Fiche d'un compte (RLS : « users:read »). Les permissions individuelles ne sont lues que pour qui peut les accorder
 * (« permissions:grant ») : jamais de donnée inutile dans la réponse. Nul si le compte n'existe pas.
 */
export async function getUserDetail(
  supabase: DbClient,
  userId: string,
  options: { withPermissions: boolean },
): Promise<UserDetail | null> {
  // Un identifiant mal formé n'atteint jamais la base.
  if (!z.uuid().safeParse(userId).success) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, full_name, email, phone, preferred_locale, is_active, created_at, user_roles!user_roles_user_id_fkey(role)',
    )
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(`Fiche du compte illisible (code ${error.code})`);
  if (!data) return null;

  let permissions: PermissionCode[] | null = null;
  if (options.withPermissions) {
    const held = await supabase
      .from('user_permissions')
      .select('permission_code')
      .eq('user_id', userId)
      .order('permission_code');
    if (held.error) throw new Error(`Permissions illisibles (code ${held.error.code})`);
    permissions = held.data.map((row) => row.permission_code as PermissionCode);
  }

  return { ...toSummary(data), phone: data.phone, locale: data.preferred_locale, permissions };
}
