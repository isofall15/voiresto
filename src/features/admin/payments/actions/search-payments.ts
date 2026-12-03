'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getPathname } from '@/i18n/navigation';
import { locales } from '@/i18n/config';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { formFields, queryOf } from '../../schemas/list-params';
import { rememberSearch } from '../../services/search-memory';
import { parsePaymentFilters } from '../schemas/payment-filters';

const field = z.string().max(300);
const FIELDS = ['locale', 'q', 'status', 'from', 'to'] as const;

/** Envoi des filtres des paiements : la référence tapée reste côté serveur, les autres filtres vont dans l'adresse. */
const search = safeAction({
  name: 'admin.payments-search',
  access: { kind: 'permission', permission: 'payments:read_all' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: z.strictObject({ locale: z.enum(locales), q: field, status: field, from: field, to: field }),
  handler: async ({ input }) => {
    const { q, status, from, to } = parsePaymentFilters(input, input.q);
    await rememberSearch('payments', q);
    const query = queryOf({ status, from, to }, Boolean(q));
    return getPathname({ href: { pathname: '/admin/payments', query }, locale: input.locale });
  },
});

export async function searchPaymentsAction(data: FormData): Promise<void> {
  const result = await search(formFields(data, FIELDS));
  if (!result.ok) throw new Error(`Recherche des paiements refusée (${result.error.code})`);
  redirect(result.data);
}
