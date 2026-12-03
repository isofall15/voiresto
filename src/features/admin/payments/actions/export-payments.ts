'use server';

import { getTranslations } from 'next-intl/server';
import { minorToDecimalString } from '@/lib/payments/amounts';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { exportRequestSchema } from '../../schemas/export';
import type { ExportFile } from '../../schemas/outcomes';
import { buildExport, collectRows } from '../../services/export';
import { recallSearch } from '../../services/search-memory';
import { paymentQuery, type AdminPayment } from '../queries/list-payments';
import { parsePaymentFilters } from '../schemas/payment-filters';

/**
 * Export CSV des paiements filtrés (« exports:create » et « payments:read_all ») : 5 000 lignes au plus, aucune donnée sur le
 * payeur, chaque export écrit au journal.
 */
export const exportPaymentsAction = safeAction({
  name: 'admin.export-payments',
  access: { kind: 'permission', permission: 'exports:create' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: exportRequestSchema,
  audit: { action: 'admin.export', resourceType: 'payment', resourceId: () => undefined },
  handler: async ({ input, auth }): Promise<ExportFile> => {
    const filters = parsePaymentFilters(input.query, await recallSearch('payments', input.query));
    const { rows, capped } = await collectRows<AdminPayment>(async (from, to) => {
      const { data, error } = await paymentQuery(auth.supabase, filters, { count: false }).range(from, to);
      return { data: data as unknown as AdminPayment[] | null, error };
    });

    const t = await getTranslations({ locale: input.locale, namespace: 'admin.export' });
    const statuses = await getTranslations({ locale: input.locale, namespace: 'subscriptions.paymentStatus' });
    const methods = await getTranslations({ locale: input.locale, namespace: 'subscriptions.methods' });

    return buildExport({
      supabase: auth.supabase,
      list: 'payments',
      headers: (
        [
          'reference',
          'providerReference',
          'provider',
          'method',
          'status',
          'amount',
          'currency',
          'initiatedAt',
          'confirmedAt',
        ] as const
      ).map((key) => t(`columns.${key}`)),
      rows: rows.map((row) => [
        row.internal_reference,
        row.provider_reference,
        row.provider_code,
        row.method ? methods(row.method) : '',
        statuses(row.status),
        row.currencies ? minorToDecimalString(row.amount_minor, row.currencies.decimals) : '',
        row.currency_code,
        row.initiated_at.slice(0, 10),
        row.confirmed_at?.slice(0, 10),
      ]),
      capped,
      filters: {
        status: filters.status ?? null,
        from: filters.from ?? null,
        to: filters.to ?? null,
        searched: Boolean(filters.q),
      },
    });
  },
});
