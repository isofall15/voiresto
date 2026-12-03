import 'server-only';
import type { DbClient } from '@/lib/security/identity';
import { dayStart, nextDayStart } from '../../schemas/list-params';
import { RESTAURANTS_PAGE_SIZE, type RestaurantFilters } from '../schemas/restaurant-filters';
import type { AdminRestaurantPage, AdminRestaurantRow } from '../types/restaurant';

/**
 * Liste des restaurants, une page de 20 à la fois, avec le client de l'administrateur : la RLS exige une permission sur les
 * restaurants. Seules les colonnes affichées sont demandées.
 */
export const LIST_COLUMNS =
  'id, name, slug, status, is_publicly_visible, deactivated_by_admin_at, neighborhood, created_at, countries(iso2, names), commune:administrative_regions!restaurants_commune_id_fkey(name), subscriptions(status, expires_at)';

/** PostgREST : page demandée au-delà du dernier résultat. */
const OUT_OF_RANGE = 'PGRST103';

type Level = 'region' | 'department' | 'arrondissement' | 'commune' | 'locality';

/** Colonne à filtrer pour l'unité choisie, d'après son niveau ; nulle si l'unité n'existe pas. */
export async function unitColumn(supabase: DbClient, unitId: string): Promise<`${Level}_id` | null> {
  const { data, error } = await supabase
    .from('administrative_regions')
    .select('country_admin_levels(hierarchy_level)')
    .eq('id', unitId)
    .maybeSingle();
  if (error) throw new Error(`Lecture de l'unité administrative impossible (code ${error.code})`);
  const levels = (data as { country_admin_levels: { hierarchy_level: Level | null } | null } | null)
    ?.country_admin_levels;
  return levels?.hierarchy_level ? `${levels.hierarchy_level}_id` : null;
}

/** Applique les filtres validés à une requête sur « restaurants » (liste et export). */
export async function restaurantQuery(
  supabase: DbClient,
  filters: RestaurantFilters,
  columns: string,
  options: { count: boolean },
) {
  let query = supabase.from('restaurants').select(columns, options.count ? { count: 'exact' } : {});
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.country) query = query.eq('country_id', filters.country);
  if (filters.unit) {
    const column = await unitColumn(supabase, filters.unit);
    // Une unité inconnue ne montre rien : jamais la liste entière à la place d'un filtre.
    query = column ? query.eq(column, filters.unit) : query.is('id', null);
  }
  if (filters.from) query = query.gte('created_at', dayStart(filters.from));
  if (filters.to) query = query.lt('created_at', nextDayStart(filters.to));
  if (filters.q) query = query.or(`name.ilike.*${filters.q}*,slug.ilike.*${filters.q}*`);
  // Une requête du client est « awaitable » : elle est rendue dans un objet pour ne pas partir au retour de la fonction.
  return { query: query.order('created_at', { ascending: false }).order('id', { ascending: true }) };
}

export async function listRestaurants(
  supabase: DbClient,
  filters: RestaurantFilters,
): Promise<AdminRestaurantPage> {
  const start = (filters.page - 1) * RESTAURANTS_PAGE_SIZE;
  const { query } = await restaurantQuery(supabase, filters, LIST_COLUMNS, { count: true });
  const { data, error, count } = await query.range(start, start + RESTAURANTS_PAGE_SIZE - 1);

  if (error) {
    if (error.code === OUT_OF_RANGE && filters.page > 1) {
      return listRestaurants(supabase, { ...filters, page: 1 });
    }
    throw new Error(`Liste des restaurants impossible (code ${error.code})`);
  }

  const total = count ?? 0;
  return {
    restaurants: (data ?? []) as unknown as AdminRestaurantRow[],
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / RESTAURANTS_PAGE_SIZE)),
  };
}
