import 'server-only';
import { z } from 'zod';
import type { DbClient } from '@/lib/security/identity';
import { dayStart, nextDayStart } from '../../schemas/list-params';
import { AUDIT_PAGE_SIZE, type AuditFilters } from '../schemas/audit-filters';

/**
 * Journal d'audit en lecture seule, une page à la fois, avec le client de l'administrateur : la RLS exige « audit:read ».
 * Ni l'empreinte de l'adresse IP ni l'identifiant de requête ne sont demandés. Les noms des auteurs ne sont lus que par qui
 * peut voir les comptes (« users:read ») ; sinon leur identifiant est affiché.
 */
const COLUMNS =
  'id, occurred_at, actor_id, actor_role, action, resource_type, resource_id, outcome, before_state, after_state';
const OUT_OF_RANGE = 'PGRST103';

export type AuditEntryView = {
  id: string;
  occurredAt: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: 'success' | 'denied' | 'error';
  before: string | null;
  after: string | null;
};

export type AuditPage = {
  entries: AuditEntryView[];
  total: number;
  page: number;
  pageCount: number;
};

const empty: AuditPage = { entries: [], total: 0, page: 1, pageCount: 1 };

/** Identifiant de l'auteur cherché : tel quel, ou retrouvé par son adresse exacte ; nul si aucun compte. */
async function actorIdOf(supabase: DbClient, actor: string): Promise<string | null> {
  if (z.uuid().safeParse(actor).success) return actor;
  const { data, error } = await supabase.from('profiles').select('id').eq('email', actor).limit(1);
  if (error) throw new Error(`Recherche de l'auteur impossible (code ${error.code})`);
  return data[0]?.id ?? null;
}

async function namesOf(supabase: DbClient, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.from('profiles').select('id, full_name').in('id', ids);
  if (error) throw new Error(`Noms des auteurs illisibles (code ${error.code})`);
  return new Map(data.map((row) => [row.id, row.full_name]));
}

const state = (value: unknown) => (value === null ? null : JSON.stringify(value));

export async function listAudit(
  supabase: DbClient,
  filters: AuditFilters,
  options: { withNames: boolean },
): Promise<AuditPage> {
  let query = supabase.from('audit_logs').select(COLUMNS, { count: 'exact' });

  if (filters.actor) {
    const actorId = await actorIdOf(supabase, filters.actor);
    if (!actorId) return empty;
    query = query.eq('actor_id', actorId);
  }
  if (filters.action) query = query.eq('action', filters.action);
  if (filters.from) query = query.gte('occurred_at', dayStart(filters.from));
  if (filters.to) query = query.lt('occurred_at', nextDayStart(filters.to));

  const start = (filters.page - 1) * AUDIT_PAGE_SIZE;
  const { data, error, count } = await query
    .order('occurred_at', { ascending: false })
    .order('id', { ascending: true })
    .range(start, start + AUDIT_PAGE_SIZE - 1);
  if (error) {
    if (error.code === OUT_OF_RANGE && filters.page > 1) {
      return listAudit(supabase, { ...filters, page: 1 }, options);
    }
    throw new Error(`Journal d'audit illisible (code ${error.code})`);
  }

  const actorIds = [...new Set(data.flatMap((row) => (row.actor_id ? [row.actor_id] : [])))];
  const names = options.withNames ? await namesOf(supabase, actorIds) : new Map<string, string>();
  const total = count ?? 0;

  return {
    entries: data.map((row) => ({
      id: row.id,
      occurredAt: row.occurred_at,
      actorId: row.actor_id,
      actorName: row.actor_id ? (names.get(row.actor_id) ?? null) : null,
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      outcome: row.outcome,
      before: state(row.before_state),
      after: state(row.after_state),
    })),
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)),
  };
}
