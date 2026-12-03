'use server';

import { z } from 'zod';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { reasonSchema } from '../../schemas/reason';
import { readAdminRpc } from '../../services/admin-rpc';
import { revalidateAfterAdminChange } from '../../services/revalidate';

/**
 * Désactiver ou rétablir un menu ou une catégorie contraire aux règles (« menus:moderate »), motif obligatoire. Le
 * restaurateur ne peut pas lever cette désactivation.
 */
export const setContentBlockAction = safeAction({
  name: 'admin.content-block',
  access: { kind: 'permission', permission: 'menus:moderate' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: z.strictObject({
    kind: z.enum(['menu', 'category']),
    id: z.uuid(),
    blocked: z.boolean(),
    reason: reasonSchema,
  }),
  audit: {
    action: 'admin.content_block',
    resourceType: 'menu',
    resourceId: (input) => input?.id,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { outcome, data } = readAdminRpc(
      await auth.supabase.rpc('admin_set_content_block', {
        p_kind: input.kind,
        p_id: input.id,
        p_blocked: input.blocked,
        p_reason: input.reason,
      }),
      'Désactivation d’un menu',
    );
    if (outcome === 'done') await revalidateAfterAdminChange(data.restaurant_id);
    return { outcome };
  },
});
