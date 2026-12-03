import 'server-only';
import type { DbClient } from '@/lib/security/identity';
import { dayStart, nextDayStart } from '../../schemas/list-params';
import { USERS_PAGE_SIZE, type UserFilters } from '../schemas/user-filters';
import type { UserPage, UserSummary } from '../types/user';

/**
 * Liste des comptes, une page de 20 à la fois, avec le client de l'administrateur : la RLS exige « users:read ». Seules les
 * colonnes affichées sont demandées.
 */
const COLUMNS =
  'id, full_name, email, is_active, created_at, user_roles!user_roles_user_id_fkey(role)';
// Second lien vers les rôles, obligatoire (« inner ») : il filtre les comptes sans réduire la liste de leurs rôles.
const ROLE_FILTER = ', role_filter:user_roles!user_roles_user_id_fkey!inner(role)';
/** PostgREST : page demandée au-delà du dernier résultat. */
const OUT_OF_RANGE = 'PGRST103';

type Row = {
  id: string;
  full_name: string;
  email: unknown;
  is_active: boolean;
  created_at: string;
  user_roles: { role: UserSummary['roles'][number] }[];
};

export function toSummary(row: Row): UserSummary {
  return {
    id: row.id,
    fullName: row.full_name,
    email: String(row.email),
    active: row.is_active,
    createdAt: row.created_at,
    roles: row.user_roles.map((entry) => entry.role).sort(),
  };
}

export async function listUsers(supabase: DbClient, filters: UserFilters): Promise<UserPage> {
  const start = (filters.page - 1) * USERS_PAGE_SIZE;
  let query = supabase
    .from('profiles')
    .select(`${COLUMNS}${filters.role ? ROLE_FILTER : ''}`, { count: 'exact' });

  if (filters.role) query = query.eq('role_filter.role', filters.role);
  if (filters.status) query = query.eq('is_active', filters.status === 'active');
  if (filters.from) query = query.gte('created_at', dayStart(filters.from));
  if (filters.to) query = query.lt('created_at', nextDayStart(filters.to));
  if (filters.q) query = query.or(`full_name.ilike.*${filters.q}*,email.ilike.*${filters.q}*`);

  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(start, start + USERS_PAGE_SIZE - 1);

  if (error) {
    if (error.code === OUT_OF_RANGE && filters.page > 1) {
      return listUsers(supabase, { ...filters, page: 1 });
    }
    throw new Error(`Liste des comptes impossible (code ${error.code})`);
  }

  const total = count ?? 0;
  return {
    users: (data as unknown as Row[]).map(toSummary),
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / USERS_PAGE_SIZE)),
  };
}
