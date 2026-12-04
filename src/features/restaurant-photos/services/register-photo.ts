import type { DbClient } from '@/lib/security/identity';
import { MAX_PHOTOS_PER_RESTAURANT, type PhotoErrorCode } from './photo-rules';
import { checkStoredFile, removeStoredFiles } from './stored-file';

export const RESTAURANT_PHOTOS_BUCKET = 'restaurant-photos';

export type RegisterPhotoInput = {
  restaurantId: string;
  /** Chemin de la photo, fixé par le serveur (voir `photo-slot.ts`). */
  mainPath: string;
  thumbnailPath: string;
  /** Texte alternatif généré à partir du nom du restaurant. */
  altText: string;
};

export type RegisterPhotoResult = { ok: true; photoId: string } | { ok: false; code: PhotoErrorCode };

/**
 * Enregistrement d'une photo déjà envoyée au stockage : le serveur RELIT le contenu des deux fichiers (photo et miniature) et
 * vérifie le type réel par la SIGNATURE BINAIRE (jamais l'extension ni le type annoncé), la taille et les dimensions. Tout fichier
 * invalide est SUPPRIMÉ du stockage et la photo n'est pas enregistrée. Écrit avec le client de l'utilisateur : la RLS
 * (propriétaire d'un restaurant modifiable) et la limite de photos de la base (réglage de la plateforme, huit au plus) s'appliquent.
 */
export async function registerPhoto(
  supabase: DbClient,
  input: RegisterPhotoInput,
): Promise<RegisterPhotoResult> {
  const paths = [input.mainPath, input.thumbnailPath];

  const existing = await supabase
    .from('restaurant_photos')
    .select('position, is_primary')
    .eq('restaurant_id', input.restaurantId);
  if (existing.error) throw new Error(`Lecture des photos impossible (code ${existing.error.code})`);
  if (existing.data.length >= MAX_PHOTOS_PER_RESTAURANT) {
    await removeStoredFiles(supabase, RESTAURANT_PHOTOS_BUCKET, paths);
    return { ok: false, code: 'limit_reached' };
  }

  const main = await checkStoredFile(supabase, RESTAURANT_PHOTOS_BUCKET, input.mainPath, 'main');
  if (!main.ok) {
    await removeStoredFiles(supabase, RESTAURANT_PHOTOS_BUCKET, paths);
    return { ok: false, code: main.code };
  }
  const thumbnail = await checkStoredFile(supabase, RESTAURANT_PHOTOS_BUCKET, input.thumbnailPath, 'thumbnail');
  if (!thumbnail.ok) {
    await removeStoredFiles(supabase, RESTAURANT_PHOTOS_BUCKET, paths);
    return { ok: false, code: thumbnail.code };
  }

  const position = existing.data.reduce((highest, photo) => Math.max(highest, photo.position + 1), 0);
  let makePrimary = !existing.data.some((photo) => photo.is_primary);

  // Deux premiers envois simultanés : un seul devient la photo principale (index unique) ; l'autre se réécrit sans l'être.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const { data, error } = await supabase
      .from('restaurant_photos')
      .insert({
        restaurant_id: input.restaurantId,
        storage_path: input.mainPath,
        thumbnail_path: input.thumbnailPath,
        position,
        is_primary: makePrimary,
        alt_text: input.altText,
        content_type: main.type,
        width: main.width,
        height: main.height,
        byte_size: main.size,
      })
      .select('id')
      .single();
    if (!error) return { ok: true, photoId: data.id };

    if (error.code === '23505' && makePrimary && attempt === 1) {
      makePrimary = false;
      continue;
    }
    await removeStoredFiles(supabase, RESTAURANT_PHOTOS_BUCKET, paths);
    // 23514 : limite de huit photos atteinte (envois simultanés).
    if (error.code === '23514') return { ok: false, code: 'limit_reached' };
    throw new Error(`Enregistrement de la photo impossible (code ${error.code})`);
  }
  await removeStoredFiles(supabase, RESTAURANT_PHOTOS_BUCKET, paths);
  throw new Error('Enregistrement de la photo impossible');
}
