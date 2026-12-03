'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getPathname } from '@/i18n/navigation';
import { locales } from '@/i18n/config';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { formFields, queryOf } from '../../schemas/list-params';
import { rememberSearch } from '../../services/search-memory';
import { parseAuditFilters } from '../schemas/audit-filters';

const field = z.string().max(300);

/** Envoi des filtres du journal : l'auteur tapé reste côté serveur, les autres filtres vont dans l'adresse. */
const search = safeAction({
  name: 'admin.audit-search',
  access: { kind: 'permission', permission: 'audit:read' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: z.strictObject({
    locale: z.enum(locales),
    actor: field,
    action: field,
    from: field,
    to: field,
  }),
  handler: async ({ input }) => {
    const { actor, action, from, to } = parseAuditFilters(input, input.actor);
    await rememberSearch('audit', actor);
    const query = queryOf({ action, from, to }, Boolean(actor));
    return getPathname({ href: { pathname: '/admin/audit', query }, locale: input.locale });
  },
});

export async function searchAuditAction(data: FormData): Promise<void> {
  const result = await search(formFields(data, ['locale', 'actor', 'action', 'from', 'to']));
  if (!result.ok) throw new Error(`Recherche du journal refusée (${result.error.code})`);
  redirect(result.data);
}
