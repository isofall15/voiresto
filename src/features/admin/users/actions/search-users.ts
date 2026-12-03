'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getPathname } from '@/i18n/navigation';
import { locales } from '@/i18n/config';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { formFields, queryOf } from '../../schemas/list-params';
import { rememberSearch } from '../../services/search-memory';
import { parseUserFilters } from '../schemas/user-filters';

const field = z.string().max(300);

/** Envoi des filtres des comptes : le texte tapé reste côté serveur, les autres filtres vont dans l'adresse. */
const search = safeAction({
  name: 'admin.users-search',
  access: { kind: 'permission', permission: 'users:read' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: z.strictObject({
    locale: z.enum(locales),
    q: field,
    role: field,
    status: field,
    from: field,
    to: field,
  }),
  handler: async ({ input }) => {
    const { q, role, status, from, to } = parseUserFilters(input, input.q);
    await rememberSearch('users', q);
    const query = queryOf({ role, status, from, to }, Boolean(q));
    return getPathname({ href: { pathname: '/admin/users', query }, locale: input.locale });
  },
});

export async function searchUsersAction(data: FormData): Promise<void> {
  const result = await search(formFields(data, ['locale', 'q', 'role', 'status', 'from', 'to']));
  if (!result.ok) throw new Error(`Recherche des comptes refusée (${result.error.code})`);
  redirect(result.data);
}
