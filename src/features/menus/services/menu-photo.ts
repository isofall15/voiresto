import { z } from 'zod';
import { formatOfPath, type PhotoErrorCode, type PhotoFormat } from '@/features/restaurant-photos/services/photo-rules';
import { checkStoredFile, removeStoredFiles } from '@/features/restaurant-photos/services/stored-file';
import type { DbClient } from '@/lib/security/identity';
import { decodeSigned, encodeSigned } from '@/lib/security/signed-value';

/**
 * Photo d'un menu : une image CARRÉE (ratio 1:1) et sa miniature, dans le seau « menu-photos », sous le dossier du restaurant, aux
 * noms générés par le serveur. Mêmes règles de contrôle qu'au prompt 14 (signature binaire, taille, dimensions, fichier invalide
 * supprimé), plus l'exigence d'une image carrée.
 */
export const MENU_PHOTOS_BUCKET = 'menu-photos';

const DOMAIN = 'menu-photo-slot:';
/** Durée de validité d'un emplacement : le temps d'envoyer les fichiers, même sur un réseau lent. */
export const MENU_SLOT_TTL_MS = 15 * 60 * 1000;
const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$/;

const slotSchema = z.strictObject({
  r: z.uuid(),
  i: z.uuid(),
  m: z.string().max(200),
  t: z.string().max(200),
  e: z.number().int(),
});

export type MenuPhotoSlot = { restaurantId: string; menuId: string; mainPath: string; thumbnailPath: string };

/** Chemin d'un fichier du stockage : `{restaurant}/{uuid}.{extension}`, nom généré par le serveur. */
export function buildMenuPhotoPath(restaurantId: string, format: PhotoFormat): string {
  return `${restaurantId}/${crypto.randomUUID()}.${format}`;
}

/** Emplacement signé (HMAC) : lie les deux chemins, le restaurant ET le menu, pour une durée limitée. Domaine propre. */
export function encodeMenuSlot(slot: MenuPhotoSlot, key: string, now: number): string {
  return encodeSigned(
    DOMAIN,
    { r: slot.restaurantId, i: slot.menuId, m: slot.mainPath, t: slot.thumbnailPath, e: now + MENU_SLOT_TTL_MS },
    key,
  );
}

/** Lit un emplacement : nul s'il est falsifié, périmé, ou si ses chemins sortent du format imposé (aucune information sur la cause). */
export function decodeMenuSlot(token: string, key: string, now: number): MenuPhotoSlot | null {
  const payload = decodeSigned(DOMAIN, token, key, slotSchema);
  if (!payload || payload.e < now) return null;
  const folder = `${payload.r}/`;
  const isFile = (path: string) =>
    path.startsWith(folder) && FILE_NAME.test(path.slice(folder.length)) && formatOfPath(path) !== null;
  if (!isFile(payload.m) || !isFile(payload.t) || payload.m === payload.t) return null;
  return { restaurantId: payload.r, menuId: payload.i, mainPath: payload.m, thumbnailPath: payload.t };
}

export type RegisterMenuPhotoResult = { ok: true } | { ok: false; code: PhotoErrorCode };

/**
 * Enregistrement de la photo d'un menu déjà envoyée au stockage : le serveur RELIT les deux fichiers (carrés, signature binaire,
 * taille, dimensions) ; tout fichier invalide est SUPPRIMÉ et le menu n'est pas modifié. Les anciens fichiers du menu sont supprimés
 * après le remplacement. Écrit avec le client de l'utilisateur : la RLS (propriétaire d'un restaurant modifiable) s'applique.
 */
export async function registerMenuPhoto(
  supabase: DbClient,
  input: { restaurantId: string; menuId: string; mainPath: string; thumbnailPath: string },
): Promise<RegisterMenuPhotoResult> {
  const fresh = [input.mainPath, input.thumbnailPath];

  const current = await supabase
    .from('restaurant_menus')
    .select('photo_path, thumbnail_path')
    .eq('id', input.menuId)
    .eq('restaurant_id', input.restaurantId)
    .maybeSingle();
  if (current.error || !current.data) {
    await removeStoredFiles(supabase, MENU_PHOTOS_BUCKET, fresh);
    throw new Error('Lecture du menu impossible');
  }

  const main = await checkStoredFile(supabase, MENU_PHOTOS_BUCKET, input.mainPath, 'main', { square: true });
  if (!main.ok) {
    await removeStoredFiles(supabase, MENU_PHOTOS_BUCKET, fresh);
    return { ok: false, code: main.code };
  }
  const thumbnail = await checkStoredFile(supabase, MENU_PHOTOS_BUCKET, input.thumbnailPath, 'thumbnail', {
    square: true,
  });
  if (!thumbnail.ok) {
    await removeStoredFiles(supabase, MENU_PHOTOS_BUCKET, fresh);
    return { ok: false, code: thumbnail.code };
  }

  const updated = await supabase
    .from('restaurant_menus')
    .update({ photo_path: input.mainPath, thumbnail_path: input.thumbnailPath })
    .eq('id', input.menuId)
    .eq('restaurant_id', input.restaurantId)
    .select('id');
  if (updated.error || updated.data.length === 0) {
    await removeStoredFiles(supabase, MENU_PHOTOS_BUCKET, fresh);
    throw new Error(`Enregistrement de la photo du menu impossible (code ${updated.error?.code ?? 'aucune ligne'})`);
  }

  const old = [current.data.photo_path, current.data.thumbnail_path].filter((path): path is string => path !== null);
  await removeStoredFiles(supabase, MENU_PHOTOS_BUCKET, old);
  return { ok: true };
}

/** Retire la photo d'un menu : les chemins sont effacés de la ligne, puis les fichiers du stockage. */
export async function removeMenuPhoto(supabase: DbClient, restaurantId: string, menuId: string): Promise<void> {
  const current = await supabase
    .from('restaurant_menus')
    .select('photo_path, thumbnail_path')
    .eq('id', menuId)
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (current.error || !current.data) throw new Error('Lecture du menu impossible');

  const cleared = await supabase
    .from('restaurant_menus')
    .update({ photo_path: null, thumbnail_path: null })
    .eq('id', menuId)
    .eq('restaurant_id', restaurantId)
    .select('id');
  if (cleared.error || cleared.data.length === 0) {
    throw new Error(`Retrait de la photo du menu impossible (code ${cleared.error?.code ?? 'aucune ligne'})`);
  }
  const old = [current.data.photo_path, current.data.thumbnail_path].filter((path): path is string => path !== null);
  await removeStoredFiles(supabase, MENU_PHOTOS_BUCKET, old);
}
