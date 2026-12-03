'use server';

import { ForbiddenError, NotFoundError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { setUserRoleSchema } from '../schemas/role-actions';

/**
 * Attribution et retrait d'un rôle (« roles:manage », permission RÉSERVÉE au superadministrateur : personne d'autre n'écrit dans
 * user_roles, et nul ne peut donc s'attribuer un rôle supérieur au sien). La base refuse de retirer le dernier
 * superadministrateur et inscrit chaque changement dans le journal, avec les rôles avant et après.
 */
const PG = { duplicate: '23505', missingAccount: '23503', constraint: '23514', refused: '42501' } as const;

export const setUserRoleAction = safeAction({
  name: 'admin.user-role',
  access: { kind: 'permission', permission: 'roles:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: setUserRoleSchema,
  audit: {
    action: 'admin.user_role',
    resourceType: 'user',
    resourceId: (input) => input?.userId,
  },
  handler: async ({ input, auth }): Promise<{ status: 'changed' }> => {
    const { userId, role, granted } = input;

    if (granted) {
      const { error } = await auth.supabase.from('user_roles').insert({ user_id: userId, role });
      if (error?.code === PG.missingAccount) throw new NotFoundError('Compte inexistant');
      if (error?.code === PG.refused) throw new ForbiddenError('Attribution refusée par la base');
      // Déjà attribué : rien à faire.
      if (error && error.code !== PG.duplicate) {
        throw new Error(`Attribution du rôle impossible (code ${error.code})`);
      }
      return { status: 'changed' };
    }

    // Les permissions individuelles d'un administrateur partent AVANT son rôle : elles ne reviendraient pas à la vie si le
    // rôle lui était rendu plus tard, et un échec entre les deux le laisse avec moins de droits, jamais avec plus.
    if (role === 'admin') {
      const cleared = await auth.supabase.from('user_permissions').delete().eq('user_id', userId);
      if (cleared.error) {
        throw new Error(`Retrait des permissions impossible (code ${cleared.error.code})`);
      }
    }
    const { error } = await auth.supabase
      .from('user_roles')
      .delete()
      .eq('user_id', userId)
      .eq('role', role);
    if (error?.code === PG.constraint) throw new ForbiddenError('Dernier superadministrateur');
    if (error) throw new Error(`Retrait du rôle impossible (code ${error.code})`);
    return { status: 'changed' };
  },
});
