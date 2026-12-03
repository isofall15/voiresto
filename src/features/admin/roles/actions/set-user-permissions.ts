'use server';

import { ForbiddenError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { setUserPermissionsSchema } from '../schemas/role-actions';

/**
 * Permissions individuelles d'un administrateur (« permissions:grant », réservée au superadministrateur). La base refuse
 * d'accorder une permission réservée et inscrit chaque ajout et chaque retrait dans le journal, avant et après.
 */
export const setUserPermissionsAction = safeAction({
  name: 'admin.user-permissions',
  access: { kind: 'permission', permission: 'permissions:grant' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: setUserPermissionsSchema,
  audit: {
    action: 'admin.user_permissions',
    resourceType: 'user',
    resourceId: (input) => input?.userId,
  },
  handler: async ({ input, auth }): Promise<{ status: 'saved' }> => {
    const { userId } = input;
    const [role, current] = await Promise.all([
      auth.supabase.from('user_roles').select('role').eq('user_id', userId).eq('role', 'admin'),
      auth.supabase.from('user_permissions').select('permission_code').eq('user_id', userId),
    ]);
    if (role.error || current.error) throw new Error('Lecture des droits du compte impossible');
    if (role.data.length === 0) throw new ForbiddenError('Compte qui n’est pas administrateur');

    const held = new Set(current.data.map((row) => row.permission_code));
    const wanted = new Set<string>(input.permissions);
    const removed = [...held].filter((code) => !wanted.has(code));
    const added = [...wanted].filter((code) => !held.has(code));

    // Les ajouts d'abord : si la base refuse l'un d'eux (permission réservée), rien d'autre n'a changé.
    if (added.length > 0) {
      const { error } = await auth.supabase
        .from('user_permissions')
        .insert(added.map((permission_code) => ({ user_id: userId, permission_code })));
      if (error?.code === '23514') throw new ForbiddenError('Permission réservée');
      if (error) throw new Error(`Ajout des permissions impossible (code ${error.code})`);
    }
    if (removed.length > 0) {
      const { error } = await auth.supabase
        .from('user_permissions')
        .delete()
        .eq('user_id', userId)
        .in('permission_code', removed);
      if (error) throw new Error(`Retrait des permissions impossible (code ${error.code})`);
    }
    return { status: 'saved' };
  },
});
