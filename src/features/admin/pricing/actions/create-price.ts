'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readAdminRpc, readWriteError } from '../../services/admin-rpc';
import { createPriceSchema } from '../schemas/pricing';
import { parseAmount } from '../services/amount';

/**
 * Nouveau prix d'un produit dans une devise, à partir de maintenant (« pricing:manage »). La base clôt la version en
 * cours sans la modifier : les abonnements et les paiements gardent le montant qu'ils ont recopié.
 */
export const createPriceAction = safeAction({
  name: 'admin.price',
  access: { kind: 'permission', permission: 'pricing:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: createPriceSchema,
  audit: { action: 'admin.price_create', resourceType: 'pricing_plan' },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const currency = await auth.supabase
      .from('currencies')
      .select('decimals')
      .eq('code', input.currencyCode)
      .maybeSingle();
    if (currency.error) readWriteError(currency.error, 'Lecture de la devise');
    if (!currency.data) return { outcome: 'unknown_currency' };

    const amountMinor = parseAmount(input.amount, currency.data.decimals);
    if (amountMinor === null) return { outcome: 'invalid_amount' };

    const { outcome } = readAdminRpc(
      await auth.supabase.rpc('admin_create_price_version', {
        p_plan_code: input.planCode,
        p_currency_code: input.currencyCode,
        p_amount_minor: amountMinor,
      }),
      'Nouveau tarif',
    );
    return { outcome };
  },
});
