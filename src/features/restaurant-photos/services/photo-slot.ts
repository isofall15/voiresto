import { z } from 'zod';
import { decodeSigned, encodeSigned } from '@/lib/security/signed-value';
import { formatOfPath, type PhotoFormat } from './photo-rules';

/**
 * « Emplacement d'envoi » d'une photo : les DEUX chemins du stockage (photo et miniature) choisis par le serveur, liés au
 * restaurant et à une heure limite par une signature HMAC. Le navigateur envoie ses fichiers à ces chemins, puis rend
 * l'emplacement au serveur pour l'enregistrement : le serveur sait ainsi que les noms viennent de lui (jamais choisis par le
 * navigateur), et qu'un emplacement ne sert que pour le restaurant et le délai prévus. Module PUR : la clé est un paramètre.
 */
const DOMAIN = 'photo-slot:';

/** Durée de validité d'un emplacement : le temps d'envoyer les fichiers, même sur un réseau lent. */
export const PHOTO_SLOT_TTL_MS = 15 * 60 * 1000;

const slotSchema = z.strictObject({
  r: z.uuid(),
  m: z.string().max(200),
  t: z.string().max(200),
  e: z.number().int(),
});

const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$/;

export type PhotoSlot = { restaurantId: string; mainPath: string; thumbnailPath: string };

/** Chemin d'un fichier du stockage : `{restaurant}/{uuid}.{extension}`, nom généré par le serveur. */
export function buildPhotoPath(restaurantId: string, format: PhotoFormat): string {
  return `${restaurantId}/${crypto.randomUUID()}.${format}`;
}

export function encodePhotoSlot(slot: PhotoSlot, key: string, now: number): string {
  return encodeSigned(
    DOMAIN,
    { r: slot.restaurantId, m: slot.mainPath, t: slot.thumbnailPath, e: now + PHOTO_SLOT_TTL_MS },
    key,
  );
}

/**
 * Lit un emplacement : nul s'il est falsifié, périmé, ou si ses chemins ne sont pas dans le dossier du restaurant, ne se
 * terminent pas par une extension attendue ou désignent le même fichier (aucune information sur la cause).
 */
export function decodePhotoSlot(token: string, key: string, now: number): PhotoSlot | null {
  const payload = decodeSigned(DOMAIN, token, key, slotSchema);
  if (!payload || payload.e < now) return null;

  // Format exact imposé par la base et le stockage : `{restaurant}/{uuid}.{extension}`, aucun autre dossier, aucun « .. ».
  const folder = `${payload.r}/`;
  const isFile = (path: string) =>
    path.startsWith(folder) && FILE_NAME.test(path.slice(folder.length)) && formatOfPath(path) !== null;
  if (!isFile(payload.m) || !isFile(payload.t) || payload.m === payload.t) return null;
  return { restaurantId: payload.r, mainPath: payload.m, thumbnailPath: payload.t };
}
