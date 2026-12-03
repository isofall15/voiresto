import 'server-only';
import { signStoragePaths } from '@/features/restaurant-photos/queries/photo-views';
import { RESTAURANT_PHOTOS_BUCKET } from '@/features/restaurant-photos/services/register-photo';
import type { DbClient } from '@/lib/security/identity';
import { QUEUE_PAGE_SIZE, type QueueFilters } from '../schemas/queue';
import type { ReviewKind } from '../schemas/review';

export type QueueItem = {
  /** Identifiant à approuver ou rejeter : la photo, ou le restaurant. */
  id: string;
  restaurantId: string;
  restaurantName: string;
  countryId: string;
  /** Date du signalement. */
  addedAt: string;
  /** Description, localité saisie ou quartier. */
  text: string | null;
  photo: { url: string; alt: string } | null;
};

export type QueuePage = { items: QueueItem[]; total: number; page: number; pageCount: number };

/** Un brouillon ou un restaurant archivé n'est pas publié : rien à vérifier. */
const UNPUBLISHED = '(draft,archived)';
const OUT_OF_RANGE = 'PGRST103';

type RestaurantRow = {
  id: string;
  name: string;
  country_id: string;
  created_at: string;
  neighborhood: string;
  description: string | null;
  manual_locality: string | null;
  manual_locality_flagged_at: string | null;
};

type PhotoRow = {
  id: string;
  storage_path: string;
  thumbnail_path: string | null;
  alt_text: string;
  created_at: string;
  restaurants: { id: string; name: string; country_id: string };
};

const RESTAURANT_COLUMNS =
  'id, name, country_id, created_at, neighborhood, description, manual_locality, manual_locality_flagged_at';

function restaurantRequest(supabase: DbClient, kind: Exclude<ReviewKind, 'photo'>) {
  const query = supabase.from('restaurants').select(RESTAURANT_COLUMNS, { count: 'exact' });
  if (kind === 'restaurant') {
    return query
      .in('status', ['pending_payment', 'active'])
      .is('reviewed_at', null)
      .order('created_at', { ascending: true });
  }
  if (kind === 'manual_locality') {
    return query
      .not('status', 'in', UNPUBLISHED)
      .not('manual_locality', 'is', null)
      .is('manual_locality_reviewed_at', null)
      .order('manual_locality_flagged_at', { ascending: true });
  }
  return query
    .not('status', 'in', UNPUBLISHED)
    .not('description', 'is', null)
    .is('description_reviewed_at', null)
    .order('created_at', { ascending: true });
}

function toPage(items: QueueItem[], total: number, page: number): QueuePage {
  return { items, total, page, pageCount: Math.max(1, Math.ceil(total / QUEUE_PAGE_SIZE)) };
}

/**
 * File de modération, 20 éléments par page, les plus anciens d'abord, avec le client de l'administrateur (RLS). Le contenu
 * est déjà visible du public : la file sert à le vérifier après coup.
 */
export async function listQueue(supabase: DbClient, filters: QueueFilters): Promise<QueuePage> {
  const { kind, page } = filters;
  const start = (page - 1) * QUEUE_PAGE_SIZE;
  const end = start + QUEUE_PAGE_SIZE - 1;

  if (kind === 'photo') {
    const { data, error, count } = await supabase
      .from('restaurant_photos')
      .select('id, storage_path, thumbnail_path, alt_text, created_at, restaurants!inner(id, name, country_id, status)', {
        count: 'exact',
      })
      .is('reviewed_at', null)
      .not('restaurants.status', 'in', UNPUBLISHED)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(start, end);
    if (error) {
      if (error.code === OUT_OF_RANGE && page > 1) return listQueue(supabase, { kind, page: 1 });
      throw new Error(`File des photos illisible (code ${error.code})`);
    }
    const rows = (data ?? []) as unknown as PhotoRow[];
    const urls = await signStoragePaths(
      supabase,
      RESTAURANT_PHOTOS_BUCKET,
      rows.map((row) => row.thumbnail_path ?? row.storage_path),
    );
    const items = rows.map((row): QueueItem => {
      const url = urls.get(row.thumbnail_path ?? row.storage_path);
      return {
        id: row.id,
        restaurantId: row.restaurants.id,
        restaurantName: row.restaurants.name,
        countryId: row.restaurants.country_id,
        addedAt: row.created_at,
        text: null,
        photo: url ? { url, alt: row.alt_text } : null,
      };
    });
    return toPage(items, count ?? 0, page);
  }

  const { data, error, count } = await restaurantRequest(supabase, kind)
    .order('id', { ascending: true })
    .range(start, end);
  if (error) {
    if (error.code === OUT_OF_RANGE && page > 1) return listQueue(supabase, { kind, page: 1 });
    throw new Error(`File de modération illisible (code ${error.code})`);
  }
  const items = ((data ?? []) as unknown as RestaurantRow[]).map(
    (row): QueueItem => ({
      id: row.id,
      restaurantId: row.id,
      restaurantName: row.name,
      countryId: row.country_id,
      addedAt: kind === 'manual_locality' ? (row.manual_locality_flagged_at ?? row.created_at) : row.created_at,
      text:
        kind === 'manual_locality' ? row.manual_locality : kind === 'description' ? row.description : row.neighborhood,
      photo: null,
    }),
  );
  return toPage(items, count ?? 0, page);
}
