import 'server-only';
import { z } from 'zod';
import { signStoragePaths } from '@/features/restaurant-photos/queries/photo-views';
import { RESTAURANT_PHOTOS_BUCKET } from '@/features/restaurant-photos/services/register-photo';
import type { DbClient } from '@/lib/security/identity';
import type { AdminRestaurantDetail, RestaurantStatus, SubscriptionStatus } from '../types/restaurant';

const COLUMNS =
  'id, name, slug, status, is_publicly_visible, deactivated_by_admin_at, description, description_hidden_at, country_id, neighborhood, manual_locality, phone_country_code, phone_number, created_at, published_at, reviewed_at, owner_id, countries(names), region:administrative_regions!restaurants_region_id_fkey(name), department:administrative_regions!restaurants_department_id_fkey(name), arrondissement:administrative_regions!restaurants_arrondissement_id_fkey(name), commune:administrative_regions!restaurants_commune_id_fkey(name), locality:administrative_regions!restaurants_locality_id_fkey(name)';

type Named = { name: string } | null;

type Row = {
  id: string;
  name: string;
  slug: string;
  status: RestaurantStatus;
  is_publicly_visible: boolean;
  deactivated_by_admin_at: string | null;
  description: string | null;
  description_hidden_at: string | null;
  country_id: string;
  neighborhood: string;
  manual_locality: string | null;
  phone_country_code: string;
  phone_number: string;
  created_at: string;
  published_at: string | null;
  reviewed_at: string | null;
  owner_id: string;
  countries: { names: Record<string, string> } | null;
  region: Named;
  department: Named;
  arrondissement: Named;
  commune: Named;
  locality: Named;
};

/**
 * Fiche d'un restaurant pour l'administration, avec le client de l'administrateur (RLS). Le nom du propriétaire n'est lu que
 * pour qui peut consulter les comptes ; l'abonnement n'apparaît que pour qui peut consulter les abonnements. Nul si le
 * restaurant n'existe pas.
 */
export async function getRestaurantDetail(
  supabase: DbClient,
  restaurantId: string,
  options: { withOwner: boolean },
): Promise<AdminRestaurantDetail | null> {
  // Un identifiant mal formé n'atteint jamais la base.
  if (!z.uuid().safeParse(restaurantId).success) return null;

  const { data, error } = await supabase
    .from('restaurants')
    .select(COLUMNS)
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error(`Fiche du restaurant illisible (code ${error.code})`);
  if (!data) return null;
  const row = data as unknown as Row;

  const [subscription, photos, owner] = await Promise.all([
    supabase
      .from('subscriptions')
      .select('id, status, expires_at')
      .eq('restaurant_id', restaurantId)
      .maybeSingle(),
    supabase
      .from('restaurant_photos')
      .select('id, storage_path, thumbnail_path, alt_text, hidden_at, position')
      .eq('restaurant_id', restaurantId)
      .order('position', { ascending: true }),
    options.withOwner
      ? supabase.from('profiles').select('full_name').eq('id', row.owner_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (subscription.error || photos.error || owner.error) {
    throw new Error('Compléments de la fiche du restaurant illisibles');
  }

  const urls = await signStoragePaths(
    supabase,
    RESTAURANT_PHOTOS_BUCKET,
    photos.data.map((photo) => photo.thumbnail_path ?? photo.storage_path),
  );
  const sub = subscription.data as {
    id: string;
    status: SubscriptionStatus;
    expires_at: string | null;
  } | null;

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    visible: row.is_publicly_visible,
    deactivatedByAdmin: row.deactivated_by_admin_at !== null,
    description: row.description,
    descriptionHidden: row.description_hidden_at !== null,
    countryId: row.country_id,
    countryNames: row.countries?.names ?? {},
    units: [row.region, row.department, row.arrondissement, row.commune, row.locality].flatMap(
      (unit) => (unit ? [unit.name] : []),
    ),
    neighborhood: row.neighborhood,
    manualLocality: row.manual_locality,
    phone: `+${row.phone_country_code} ${row.phone_number}`,
    createdAt: row.created_at,
    publishedAt: row.published_at,
    reviewedAt: row.reviewed_at,
    ownerId: row.owner_id,
    ownerName: (owner.data as { full_name: string } | null)?.full_name ?? null,
    subscription: sub ? { id: sub.id, status: sub.status, expiresAt: sub.expires_at } : null,
    photos: photos.data.flatMap((photo) => {
      const url = urls.get(photo.thumbnail_path ?? photo.storage_path);
      return url
        ? [{ id: photo.id, url, alt: photo.alt_text, hidden: photo.hidden_at !== null }]
        : [];
    }),
  };
}
