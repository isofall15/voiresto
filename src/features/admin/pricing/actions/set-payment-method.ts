'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readWriteError } from '../../services/admin-rpc';
import { setPaymentMethodSchema } from '../schemas/pricing';

/**
 * Propose ou retire un moyen de paiement dans un pays (« pricing:manage »). Un moyen jamais proposé est créé ; le retirer
 * le désactive (la ligne reste). La base journalise chaque écriture.
 */
export const setPaymentMethodAction = safeAction({
  name: 'admin.payment_method',
  access: { kind: 'permission', permission: 'pricing:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: setPaymentMethodSchema,
  audit: {
    action: 'admin.payment_method_change',
    resourceType: 'country',
    resourceId: (input) => input?.countryId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const updated = await auth.supabase
      .from('country_payment_methods')
      .update({ is_active: input.active })
      .eq('country_id', input.countryId)
      .eq('method', input.method)
      .select('method');
    if (updated.error) readWriteError(updated.error, 'Moyen de paiement');
    if (updated.data.length === 0 && input.active) {
      const inserted = await auth.supabase
        .from('country_payment_methods')
        .insert({ country_id: input.countryId, method: input.method, is_active: true });
      if (inserted.error) readWriteError(inserted.error, 'Moyen de paiement');
    }
    return { outcome: 'done' };
  },
});
