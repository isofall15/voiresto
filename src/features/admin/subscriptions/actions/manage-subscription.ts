'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readAdminRpc } from '../../services/admin-rpc';
import { revalidateAfterAdminChange } from '../../services/revalidate';
import { manageSubscriptionSchema } from '../schemas/subscription-actions';

/**
 * Prolongation exceptionnelle, suspension, rétablissement ou annulation d'un abonnement (« subscriptions:manage »), motif
 * obligatoire. La base contrôle la transition, ajuste le restaurant et écrit le journal avant et après.
 */
export const manageSubscriptionAction = safeAction({
  name: 'admin.subscription',
  access: { kind: 'permission', permission: 'subscriptions:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: manageSubscriptionSchema,
  audit: {
    action: 'admin.subscription_change',
    resourceType: 'subscription',
    resourceId: (input) => input?.subscriptionId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { outcome, data } = readAdminRpc(
      await auth.supabase.rpc('admin_manage_subscription', {
        p_subscription_id: input.subscriptionId,
        p_action: input.action,
        p_reason: input.reason,
        ...(input.action === 'extend' ? { p_days: input.days } : {}),
      }),
      'Gestion d’un abonnement',
    );
    if (outcome === 'done') await revalidateAfterAdminChange(data.restaurant_id);
    return { outcome };
  },
});
