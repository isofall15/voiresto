'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readAdminRpc } from '../../services/admin-rpc';
import { revalidateAfterAdminChange } from '../../services/revalidate';
import { reviewItemSchema } from '../schemas/review';

/**
 * Approuver ou rejeter une information publiée (« restaurants:moderate ») : fiche, description, photo ou localité saisie.
 * Motif obligatoire au rejet. Le rejet d'une fiche la suspend, ce que la base n'accepte qu'avec « restaurants:suspend ».
 */
export const reviewItemAction = safeAction({
  name: 'admin.review-item',
  access: { kind: 'permission', permission: 'restaurants:moderate' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: reviewItemSchema,
  audit: {
    action: 'admin.review_item',
    resourceType: 'restaurant',
    resourceId: (input) => input?.id,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { outcome, data } = readAdminRpc(
      await auth.supabase.rpc('admin_review_item', {
        p_kind: input.kind,
        p_id: input.id,
        p_decision: input.decision,
        ...(input.decision === 'reject' ? { p_reason: input.reason } : {}),
      }),
      'Modération',
    );
    if (outcome === 'done') await revalidateAfterAdminChange(data.restaurant_id);
    return { outcome };
  },
});
