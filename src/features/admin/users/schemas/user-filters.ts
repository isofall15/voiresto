import { z } from 'zod';
import {
  first,
  isoDay,
  lenient,
  pageNumber,
  type SearchParams,
} from '../../schemas/list-params';

/** Comptes affichés par page : jamais la liste entière (prompt 20). */
export const USERS_PAGE_SIZE = 20;

/** Rôles proposés au filtre et à l'attribution : « visitor » désigne l'absence de compte, il n'est jamais attribué. */
export const ASSIGNABLE_ROLES = ['restaurateur', 'admin', 'superadmin'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export type UserFilters = {
  q?: string | undefined;
  role?: AssignableRole | undefined;
  status?: 'active' | 'suspended' | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page: number;
};

const SEARCH_MAX = 100;

/**
 * Texte cherché, débarrassé des caractères qui ont un sens dans un filtre de l'API (virgule, parenthèses, guillemets,
 * barre oblique inversée) ou dans un motif (« % », « * ») : il ne peut ni casser la requête ni l'élargir.
 */
export function sanitizeSearch(value: string): string {
  return value
    .replace(/[%*\\"(),]/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, SEARCH_MAX);
}

/** `search` est le texte tapé : il ne vient jamais de l'adresse (voir services/search-memory.ts). */
export function parseUserFilters(params: SearchParams, search = ''): UserFilters {
  return {
    q: sanitizeSearch(search) || undefined,
    role: lenient(z.enum(ASSIGNABLE_ROLES), first(params, 'role')),
    status: lenient(z.enum(['active', 'suspended']), first(params, 'status')),
    from: lenient(isoDay, first(params, 'from')),
    to: lenient(isoDay, first(params, 'to')),
    page: pageNumber(params),
  };
}
