'use server';

import { z } from 'zod';
import type { PermissionCode } from '@/lib/security/permissions';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { reasonSchema } from '../../schemas/reason';
import { readAdminRpc } from '../../services/admin-rpc';
import { revalidateAfterAdminChange } from '../../services/revalidate';

/**
 * Suspendre, désactiver ou réactiver un restaurant : une action par permission, motif obligatoire. La base revérifie tout,
 * recalcule la visibilité et écrit le journal avec l'état avant et après ; l'action ajoute sa propre ligne, refus compris.
 * Les pages publiques du restaurant sont ensuite régénérées.
 */
function statusAction(action: 'suspend' | 'deactivate' | 'activate', permission: PermissionCode) {
  return safeAction({
    name: `admin.restaurant-${action}`,
    access: { kind: 'permission', permission },
    rateLimit: RATE_LIMIT_RULES.admin,
    schema: z.strictObject({ restaurantId: z.uuid(), reason: reasonSchema }),
    audit: {
      action: `admin.restaurant_${action}`,
      resourceType: 'restaurant',
      resourceId: (input) => input?.restaurantId,
    },
    handler: async ({ input, auth }): Promise<AdminResult> => {
      const { outcome } = readAdminRpc(
        await auth.supabase.rpc('admin_set_restaurant_status', {
          p_restaurant_id: input.restaurantId,
          p_action: action,
          p_reason: input.reason,
        }),
        'Changement de statut',
      );
      if (outcome === 'done') await revalidateAfterAdminChange(input.restaurantId);
      return { outcome };
    },
  });
}

export const suspendRestaurantAction = statusAction('suspend', 'restaurants:suspend');
export const deactivateRestaurantAction = statusAction('deactivate', 'restaurants:deactivate');
export const activateRestaurantAction = statusAction('activate', 'restaurants:activate');
