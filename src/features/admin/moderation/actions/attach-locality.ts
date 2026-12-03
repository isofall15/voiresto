'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readAdminRpc } from '../../services/admin-rpc';
import { revalidateAfterAdminChange } from '../../services/revalidate';
import { attachLocalitySchema } from '../schemas/review';

/** Rattacher une localité saisie à la main à une unité officielle de la hiérarchie (« restaurants:moderate »). */
export const attachLocalityAction = safeAction({
  name: 'admin.attach-locality',
  access: { kind: 'permission', permission: 'restaurants:moderate' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: attachLocalitySchema,
  audit: {
    action: 'admin.attach_locality',
    resourceType: 'restaurant',
    resourceId: (input) => input?.restaurantId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { outcome } = readAdminRpc(
      await auth.supabase.rpc('admin_attach_locality', {
        p_restaurant_id: input.restaurantId,
        p_unit_id: input.unitId,
        p_reason: input.reason,
      }),
      'Rattachement d’une localité',
    );
    if (outcome === 'done') await revalidateAfterAdminChange(input.restaurantId);
    return { outcome };
  },
});
