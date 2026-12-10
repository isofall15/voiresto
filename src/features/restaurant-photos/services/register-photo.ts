import { ForbiddenError } from '@/lib/security/errors';
import type { DbClient } from '@/lib/security/identity';
import type { PhotoRegistry } from './photo-registry';
import { MAX_PHOTOS_PER_RESTAURANT, type PhotoErrorCode } from './photo-rules';
import { checkStoredFile, removeStoredFiles } from './stored-file';

export const RESTAURANT_PHOTOS_BUCKET = 'restaurant-photos';

export type RegisterPhotoInput = {
  /** Identité de l'utilisateur connecté : la base la revérifie (propriétaire, restaurant modifiable). */
  actorId: string;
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
 * invalide est SUPPRIMÉ du stockage et la photo n'est pas enregistrée. Les lectures et suppressions se font avec le client de
 * l'utilisateur (RLS du stockage) ; la LIGNE de la photo est écrite par le serveur seul (le `registry` transmis par l'action, voir
 * `photo-registry.ts` : fonction de la base réservée à la clé de service) : le propriétaire ne peut plus l'écrire lui-même (F7). La base revérifie le propriétaire, l'état
 * du restaurant, l'identité des fichiers relus, la limite de huit photos, et fixe la position et la photo principale.
 */
export async function registerPhoto(
  supabase: DbClient,
  input: RegisterPhotoInput,
  registry: Pick<PhotoRegistry, 'recordRestaurantPhoto'>,
): Promise<RegisterPhotoResult> {
  const paths = [input.mainPath, input.thumbnailPath];

  const existing = await supabase.from('restaurant_photos').select('id').eq('restaurant_id', input.restaurantId);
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

  let recorded: Awaited<ReturnType<PhotoRegistry['recordRestaurantPhoto']>>;
  try {
    recorded = await registry.recordRestaurantPhoto({
      actorId: input.actorId,
      restaurantId: input.restaurantId,
      main: { path: input.mainPath, objectId: main.objectId },
      thumbnail: { path: input.thumbnailPath, objectId: thumbnail.objectId },
      altText: input.altText,
      contentType: main.type,
      width: main.width,
      height: main.height,
      byteSize: main.size,
    });
  } catch (error) {
    // Erreur inattendue de la base : aucun fichier non enregistré ne reste dans le stockage.
    await removeStoredFiles(supabase, RESTAURANT_PHOTOS_BUCKET, paths);
    throw error;
  }
  if (recorded.ok) return { ok: true, photoId: recorded.photoId };

  await removeStoredFiles(supabase, RESTAURANT_PHOTOS_BUCKET, paths);
  // Restaurant suspendu ou archivé entre-temps : « interdit », jamais le détail.
  if (recorded.code === 'forbidden') throw new ForbiddenError('Enregistrement de la photo refusé');
  return { ok: false, code: recorded.code };
}
