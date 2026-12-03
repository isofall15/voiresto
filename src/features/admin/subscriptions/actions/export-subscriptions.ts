'use server';

import { getTranslations } from 'next-intl/server';
import { minorToDecimalString } from '@/lib/payments/amounts';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { exportRequestSchema } from '../../schemas/export';
import type { ExportFile } from '../../schemas/outcomes';
import { buildExport, collectRows } from '../../services/export';
import { subscriptionQuery, type AdminSubscription } from '../queries/list-subscriptions';
import { parseSubscriptionFilters } from '../schemas/subscription-filters';

/** Export CSV des abonnements filtrés (« exports:create » et « subscriptions:read_all ») : plafonné et inscrit au journal. */
export const exportSubscriptionsAction = safeAction({
  name: 'admin.export-subscriptions',
  access: { kind: 'permission', permission: 'exports:create' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: exportRequestSchema,
  audit: { action: 'admin.export', resourceType: 'subscription', resourceId: () => undefined },
  handler: async ({ input, auth }): Promise<ExportFile> => {
    const filters = parseSubscriptionFilters(input.query);
    const { rows, capped } = await collectRows<AdminSubscription>(async (from, to) => {
      const { data, error } = await subscriptionQuery(auth.supabase, filters, { count: false }).range(from, to);
      return { data: data as unknown as AdminSubscription[] | null, error };
    });

    const t = await getTranslations({ locale: input.locale, namespace: 'admin.export' });
    const statuses = await getTranslations({ locale: input.locale, namespace: 'manageRestaurants.subscription' });

    return buildExport({
      supabase: auth.supabase,
      list: 'subscriptions',
      headers: (['reference', 'restaurant', 'status', 'amount', 'currency', 'startedAt', 'expiresAt'] as const).map(
        (key) => t(`columns.${key}`),
      ),
      rows: rows.map((row) => [
        row.id,
        row.restaurants?.name ?? row.restaurant_id,
        statuses(row.status),
        row.amount_minor !== null && row.currencies ? minorToDecimalString(row.amount_minor, row.currencies.decimals) : '',
        row.currency_code,
        row.started_at?.slice(0, 10),
        row.expires_at?.slice(0, 10),
      ]),
      capped,
      filters: { status: filters.status ?? null, from: filters.from ?? null, to: filters.to ?? null },
    });
  },
});
