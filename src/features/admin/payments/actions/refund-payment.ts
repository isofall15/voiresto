'use server';

import { z } from 'zod';
import { getRegistry } from '@/lib/payments/registry';
import { logger } from '@/lib/security/logger';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { reasonSchema } from '../../schemas/reason';
import { readAdminRpc } from '../../services/admin-rpc';

const begun = z.object({
  refund_id: z.uuid(),
  amount_minor: z.number().int().positive(),
  currency_code: z.string(),
  provider_reference: z.string(),
  internal_reference: z.string(),
});

/**
 * Remboursement intégral du montant restant d'un paiement confirmé (« payments:refund »), motif obligatoire.
 *
 * 1. On vérifie d'abord que le prestataire du paiement sait rembourser : sinon, rien n'est enregistré.
 * 2. La base crée la demande (en attente, une seule à la fois) et l'écrit au journal.
 * 3. Le prestataire est appelé, avec les montants lus en base et jamais ceux du navigateur.
 *
 * Si l'appel au prestataire échoue, on ne sait pas s'il a remboursé : la demande reste « en attente », ce qui interdit
 * d'en envoyer une seconde. La confirmation arrive par la notification du prestataire.
 */
export const refundPaymentAction = safeAction({
  name: 'admin.refund',
  access: { kind: 'permission', permission: 'payments:refund' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: z.strictObject({ paymentId: z.uuid(), reason: reasonSchema }),
  audit: {
    action: 'admin.payment_refund',
    resourceType: 'payment',
    resourceId: (input) => input?.paymentId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const payment = await auth.supabase
      .from('payments')
      .select('provider_code')
      .eq('id', input.paymentId)
      .maybeSingle();
    if (payment.error) throw new Error(`Lecture du paiement impossible : ${payment.error.code}`);
    if (!payment.data) return { outcome: 'not_found' };

    const provider = (await getRegistry()).get(payment.data.provider_code);
    if (!provider?.refund) return { outcome: 'refund_unsupported' };

    const { outcome, data } = readAdminRpc(
      await auth.supabase.rpc('admin_begin_refund', {
        p_payment_id: input.paymentId,
        p_reason: input.reason,
      }),
      'Demande de remboursement',
    );
    if (outcome !== 'done') return { outcome };
    const request = begun.parse(data);

    try {
      const sent = await provider.refund({
        internalReference: request.internal_reference,
        providerReference: request.provider_reference,
        amountMinor: request.amount_minor,
        currencyCode: request.currency_code,
      });
      readAdminRpc(
        await auth.supabase.rpc('admin_record_refund_reference', {
          p_refund_id: request.refund_id,
          p_provider_reference: sent.providerRefundReference,
        }),
        'Référence du remboursement',
      );
    } catch (error) {
      logger.error('admin.refund_uncertain', {
        refundId: request.refund_id,
        error: error instanceof Error ? error.name : 'inconnue',
      });
      return { outcome: 'refund_uncertain' };
    }
    return { outcome: 'done' };
  },
});
