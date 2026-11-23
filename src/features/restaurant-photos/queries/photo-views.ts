import 'server-only';
import type { DbClient } from '@/lib/security/identity';
import { RESTAURANT_PHOTOS_BUCKET } from '../services/register-photo';
import type { PhotoView } from '../types/photos';

/**
 * Durée de validité des adresses signées : une heure (les seaux sont privés, aucune adresse publique permanente). Une page
 * ouverte plus longtemps se recharge pour obtenir de nouvelles adresses.
 */
export const SIGNED_URL_SECONDS = 60 * 60;

/** Adresses signées de plusieurs fichiers, en une seule requête ; un fichier sans adresse est simplement absent du résultat. */
async function signPaths(supabase: DbClient, paths: readonly string[]): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (paths.length === 0) return urls;
  const { data, error } = await supabase.storage
    .from(RESTAURANT_PHOTOS_BUCKET)
    .createSignedUrls([...paths], SIGNED_URL_SECONDS);
  if (error) throw new Error('Signature des adresses des photos impossible');
  for (const entry of data) {
    if (entry.path && entry.signedUrl && !entry.error) urls.set(entry.path, entry.signedUrl);
  }
  return urls;
}

/** Photos d'un restaurant dans l'ordre d'affichage, avec l'adresse signée de la miniature (ou de la photo à défaut). */
export async function listRestaurantPhotos(
  supabase: DbClient,
  restaurantId: string,
): Promise<PhotoView[]> {
  const { data, error } = await supabase
    .from('restaurant_photos')
    .select('id, storage_path, thumbnail_path, alt_text, is_primary, position')
    .eq('restaurant_id', restaurantId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Lecture des photos impossible (code ${error.code})`);

  const urls = await signPaths(
    supabase,
    data.flatMap((photo) => (photo.thumbnail_path ? [photo.thumbnail_path] : [photo.storage_path])),
  );
  return data.flatMap((photo) => {
    const url = urls.get(photo.thumbnail_path ?? photo.storage_path);
    return url
      ? [{ id: photo.id, alt: photo.alt_text, isPrimary: photo.is_primary, position: photo.position, url }]
      : [];
  });
}

/** Photo principale (miniature) de chaque restaurant demandé ; absente si le restaurant n'a pas de photo. */
export async function loadPrimaryPhotos(
  supabase: DbClient,
  restaurantIds: readonly string[],
): Promise<Map<string, { url: string; alt: string }>> {
  const result = new Map<string, { url: string; alt: string }>();
  if (restaurantIds.length === 0) return result;

  const { data, error } = await supabase
    .from('restaurant_photos')
    .select('restaurant_id, storage_path, thumbnail_path, alt_text')
    .in('restaurant_id', [...restaurantIds])
    .eq('is_primary', true);
  if (error) throw new Error(`Lecture des photos impossible (code ${error.code})`);

  const urls = await signPaths(
    supabase,
    data.map((photo) => photo.thumbnail_path ?? photo.storage_path),
  );
  for (const photo of data) {
    const url = urls.get(photo.thumbnail_path ?? photo.storage_path);
    if (url) result.set(photo.restaurant_id, { url, alt: photo.alt_text });
  }
  return result;
}
