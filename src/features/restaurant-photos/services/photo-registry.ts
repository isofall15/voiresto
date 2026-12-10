import 'server-only';
import { logger } from '@/lib/security/logger';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * ENREGISTREMENT DES PHOTOS PAR LE SERVEUR (campagne d'attaque, constat F7, docs/security.md section 23).
 *
 * Le propriétaire d'un restaurant n'a plus aucun droit d'écrire lui-même la ligne d'une photo ni le chemin de la photo d'un menu :
 * sinon il publierait un fichier déposé directement dans le stockage, que personne n'a relu. Seules deux fonctions de la base,
 * RÉSERVÉES À LA CLÉ DE SERVICE, les écrivent ; ce fichier est le SEUL endroit de l'application qui les appelle.
 *
 * C'est une exception documentée à la règle « la clé de service n'est jamais utilisée pour l'opération d'un utilisateur
 * ordinaire » (docs/security.md, section 21.1, règle 6), du même ordre que `restaurant-status.ts`. Elle n'est sûre que parce que :
 *  - l'appelant a déjà vérifié l'identité et la propriété du restaurant (`safeAction`, `access.kind === 'owner'`) ET relu les
 *    fichiers (signature binaire, poids, dimensions) ;
 *  - l'identité de l'acteur est transmise À LA FONCTION, qui revérifie dans la base le propriétaire, l'état du restaurant, le
 *    fichier (même identifiant d'objet que celui relu, même poids) ;
 *  - aucune donnée du navigateur n'arrive ici sans avoir été validée et signée en amont (emplacement signé).
 */

/** Refus d'enregistrement : jamais le message de la base, seulement une cause connue. */
export type RegistryRefusal = 'limit_reached' | 'missing_file' | 'forbidden';

type StoredObject = { path: string; objectId: string };

/** Traduit l'erreur de la base en refus connu ; toute autre erreur est levée (code SQLSTATE seulement, jamais de message). */
function refusalOf(operation: string, code: string | undefined): RegistryRefusal {
  // 23514 : limite de huit photos (ou règle de chemin, impossible avec des chemins du serveur) ; P0002 : fichier absent ou
  // remplacé ; 42501 : restaurant introuvable, suspendu ou archivé, ou acteur qui n'en est pas le propriétaire.
  if (code === '23514') return 'limit_reached';
  if (code === 'P0002') return 'missing_file';
  if (code === '42501') return 'forbidden';
  logger.error('photo_registry_failed', { operation, sqlState: code ?? 'inconnu' });
  throw new Error(`Enregistrement impossible (code ${code ?? 'inconnu'})`);
}

export type RecordRestaurantPhotoInput = {
  actorId: string;
  restaurantId: string;
  main: StoredObject;
  thumbnail: StoredObject;
  altText: string;
  contentType: string;
  width: number;
  height: number;
  byteSize: number;
};

/** Enregistre la photo d'un restaurant ; position et photo principale sont fixées par la base. */
export async function recordRestaurantPhoto(
  input: RecordRestaurantPhotoInput,
): Promise<{ ok: true; photoId: string } | { ok: false; code: RegistryRefusal }> {
  const { data, error } = await createAdminClient().rpc('register_restaurant_photo', {
    p_actor: input.actorId,
    p_restaurant_id: input.restaurantId,
    p_storage_path: input.main.path,
    p_storage_object_id: input.main.objectId,
    p_thumbnail_path: input.thumbnail.path,
    p_thumbnail_object_id: input.thumbnail.objectId,
    p_alt_text: input.altText,
    p_content_type: input.contentType,
    p_width: input.width,
    p_height: input.height,
    p_byte_size: input.byteSize,
  });
  if (error) return { ok: false, code: refusalOf('register_restaurant_photo', error.code) };
  return { ok: true, photoId: data };
}

export type SetMenuPhotoInput = {
  actorId: string;
  restaurantId: string;
  menuId: string;
  /** Les deux ensemble, ou `null` pour retirer la photo du menu. */
  photo: { main: StoredObject; thumbnail: StoredObject } | null;
};

/** Pose, remplace ou retire (`photo: null`) la photo d'un menu. */
export async function setMenuPhoto(
  input: SetMenuPhotoInput,
): Promise<{ ok: true } | { ok: false; code: RegistryRefusal }> {
  const { error } = await createAdminClient().rpc('set_menu_photo', {
    p_actor: input.actorId,
    p_restaurant_id: input.restaurantId,
    p_menu_id: input.menuId,
    // Paramètres omis = « null » côté base : la photo et sa miniature sont retirées ensemble.
    p_photo_path: input.photo?.main.path,
    p_photo_object_id: input.photo?.main.objectId,
    p_thumbnail_path: input.photo?.thumbnail.path,
    p_thumbnail_object_id: input.photo?.thumbnail.objectId,
  });
  if (error) return { ok: false, code: refusalOf('set_menu_photo', error.code) };
  return { ok: true };
}

/**
 * Registre transmis par les ACTIONS serveur aux services d'enregistrement. Les services ne l'importent pas : ils sont aussi
 * lus par des composants du navigateur et des pages publiques (noms des seaux), qui ne doivent jamais atteindre la clé de service.
 */
export type PhotoRegistry = {
  recordRestaurantPhoto: typeof recordRestaurantPhoto;
  setMenuPhoto: typeof setMenuPhoto;
};

export const serverPhotoRegistry: PhotoRegistry = { recordRestaurantPhoto, setMenuPhoto };
