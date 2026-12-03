import { z } from 'zod';
import { first, isoDay, lenient, pageNumber, type SearchParams } from '../../schemas/list-params';

export const AUDIT_PAGE_SIZE = 20;

/** « ressource.opération », la même forme que la contrainte de la table audit_logs. */
const actionName = z
  .string()
  .max(100)
  .regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);

export type AuditFilters = {
  /** Identifiant ou adresse e-mail complète de l'auteur. */
  actor?: string | undefined;
  action?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page: number;
};

/** `authorSearch` est l'auteur tapé : il ne vient jamais de l'adresse (voir services/search-memory.ts). */
export function parseAuditFilters(params: SearchParams, authorSearch = ''): AuditFilters {
  const actor = authorSearch.trim().toLowerCase();
  return {
    actor: lenient(z.union([z.uuid(), z.email().max(254)]), actor),
    action: lenient(actionName, first(params, 'action').toLowerCase()),
    from: lenient(isoDay, first(params, 'from')),
    to: lenient(isoDay, first(params, 'to')),
    page: pageNumber(params),
  };
}
