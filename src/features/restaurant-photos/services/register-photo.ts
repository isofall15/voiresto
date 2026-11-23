import type { DbClient } from '@/lib/security/identity';
import {
  MAX_PHOTOS_PER_RESTAURANT,
  formatOfPath,
  maxBytesFor,
  verifyPhotoBytes,
  type PhotoErrorCode,
  type PhotoKind,
} from './photo-rules';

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

type Checked = { ok: true; size: number; width: number; height: number; type: string } | { ok: false; code: PhotoErrorCode };

/** Supprime les fichiers d'un envoi refusé : aucun fichier invalide ne reste dans le stockage. */
async function removeFiles(supabase: DbClient, paths: readonly string[]): Promise<void> {
  await supabase.storage.from(RESTAURANT_PHOTOS_BUCKET).remove([...paths]);
}

/** Taille déclarée par le stockage pour un fichier du dossier du restaurant ; nulle si le fichier n'existe pas. */
async function storedSize(supabase: DbClient, path: string): Promise<number | null> {
  const slash = path.indexOf('/');
  const folder = path.slice(0, slash);
  const name = path.slice(slash + 1);
  const { data, error } = await supabase.storage
    .from(RESTAURANT_PHOTOS_BUCKET)
    .list(folder, { search: name, limit: 5 });
  if (error) throw new Error('Lecture du stockage impossible');
  const entry = data.find((item) => item.name === name);
  const size = entry?.metadata?.size;
  return typeof size === 'number' ? size : entry ? 0 : null;
}

/** Contrôle un fichier du stockage : taille (avant de le télécharger), puis signature, extension et dimensions. */
async function checkStoredFile(supabase: DbClient, path: string, kind: PhotoKind): Promise<Checked> {
  const format = formatOfPath(path);
  if (!format) return { ok: false, code: 'unsupported_type' };

  const size = await storedSize(supabase, path);
  if (size === null) return { ok: false, code: 'missing_file' };
  // Un fichier démesuré n'est jamais téléchargé : il est refusé d'après la taille déclarée par le stockage.
  if (size > maxBytesFor(kind)) return { ok: false, code: 'too_large' };

  const { data, error } = await supabase.storage.from(RESTAURANT_PHOTOS_BUCKET).download(path);
  if (error || !data) return { ok: false, code: 'missing_file' };
  const bytes = new Uint8Array(await data.arrayBuffer());

  const verdict = verifyPhotoBytes(bytes, { kind, format });
  if (!verdict.ok) return verdict;
  return { ok: true, size: verdict.size, width: verdict.info.width, height: verdict.info.height, type: verdict.info.type };
}

/**
 * Enregistrement d'une photo déjà envoyée au stockage : le serveur RELIT le contenu des deux fichiers (photo et miniature) et
 * vérifie le type réel par la SIGNATURE BINAIRE (jamais l'extension ni le type annoncé), la taille et les dimensions. Tout fichier
 * invalide est SUPPRIMÉ du stockage et la photo n'est pas enregistrée. Écrit avec le client de l'utilisateur : la RLS
 * (propriétaire d'un restaurant modifiable) et la limite de huit photos de la base s'appliquent.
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
    await removeFiles(supabase, paths);
    return { ok: false, code: 'limit_reached' };
  }

  const main = await checkStoredFile(supabase, input.mainPath, 'main');
  if (!main.ok) {
    await removeFiles(supabase, paths);
    return { ok: false, code: main.code };
  }
  const thumbnail = await checkStoredFile(supabase, input.thumbnailPath, 'thumbnail');
  if (!thumbnail.ok) {
    await removeFiles(supabase, paths);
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
    await removeFiles(supabase, paths);
    // 23514 : limite de huit photos atteinte (envois simultanés).
    if (error.code === '23514') return { ok: false, code: 'limit_reached' };
    throw new Error(`Enregistrement de la photo impossible (code ${error.code})`);
  }
  await removeFiles(supabase, paths);
  throw new Error('Enregistrement de la photo impossible');
}
