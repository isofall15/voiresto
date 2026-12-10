import { hasPositionMetadata, readImageInfo, type ImageInfo } from './image-meta';

/**
 * Règles des photos d'un restaurant (prompt 14), partagées par le navigateur (qui prépare les images) et par le serveur (qui
 * revérifie tout : le navigateur n'est jamais cru).
 *
 *  - huit photos au plus par restaurant (la base le garantit aussi : `private.enforce_photo_limit`) ;
 *  - image principale : 1 200 px de large au plus ; miniature : 400 px de large au plus ;
 *  - objectif de poids : moins de 200 Kio (le navigateur le vise) ; limite DURE du serveur : 1 Mio (photo) et 256 Kio (miniature) ;
 *  - types acceptés : WebP (visé) et JPEG (repli des navigateurs qui ne savent pas produire du WebP), reconnus par leur
 *    SIGNATURE BINAIRE, jamais par l'extension ni par le type annoncé ; tout le reste (exécutable renommé en .jpg, HTML, SVG, GIF,
 *    PNG) est refusé ;
 *  - aucune photo ne porte l'endroit où elle a été prise : le navigateur le retire, le serveur refuse le fichier qui l'a gardé.
 */
export const MAX_PHOTOS_PER_RESTAURANT = 8;
export const PHOTO_MAX_WIDTH = 1200;
export const THUMBNAIL_MAX_WIDTH = 400;
/** Hauteur maximale : une photo en portrait reste possible, une image démesurée est refusée. */
export const PHOTO_MAX_HEIGHT = 4000;
export const PHOTO_TARGET_BYTES = 200 * 1024;
export const PHOTO_MAX_BYTES = 1024 * 1024;
export const THUMBNAIL_MAX_BYTES = 256 * 1024;

export const PHOTO_FORMATS = ['webp', 'jpg'] as const;
export type PhotoFormat = (typeof PHOTO_FORMATS)[number];

export const PHOTO_MIME_BY_FORMAT: Record<PhotoFormat, 'image/webp' | 'image/jpeg'> = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
};

export type PhotoKind = 'main' | 'thumbnail';

/** Codes de refus d'une photo (traduits par `restaurantPhotos.errors.*`). */
export type PhotoErrorCode =
  | 'empty'
  | 'too_large'
  | 'unsupported_type'
  | 'extension_mismatch'
  | 'invalid_dimensions'
  | 'private_metadata'
  | 'missing_file'
  | 'limit_reached';

export type PhotoCheck = { ok: true; info: ImageInfo; size: number } | { ok: false; code: PhotoErrorCode };

/** Format (extension) d'après le chemin d'un fichier du stockage : `{restaurant}/{uuid}.webp` donne `webp`. */
export function formatOfPath(path: string): PhotoFormat | null {
  const extension = path.slice(path.lastIndexOf('.') + 1);
  return (PHOTO_FORMATS as readonly string[]).includes(extension) ? (extension as PhotoFormat) : null;
}

/**
 * Contrôle d'un fichier déjà dans le stockage à partir de ses octets : taille, type RÉEL par la signature (identique à
 * l'extension du chemin que le serveur a fixée), dimensions lues dans l'en-tête.
 */
export function verifyPhotoBytes(
  bytes: Uint8Array,
  options: { kind: PhotoKind; format: PhotoFormat; /** Photo de menu : ratio 1:1, largeur égale à la hauteur. */ square?: boolean },
): PhotoCheck {
  if (bytes.length === 0) return { ok: false, code: 'empty' };
  const maxBytes = options.kind === 'main' ? PHOTO_MAX_BYTES : THUMBNAIL_MAX_BYTES;
  if (bytes.length > maxBytes) return { ok: false, code: 'too_large' };

  const info = readImageInfo(bytes);
  if (!info || (info.type !== 'image/webp' && info.type !== 'image/jpeg')) {
    return { ok: false, code: 'unsupported_type' };
  }
  if (info.type !== PHOTO_MIME_BY_FORMAT[options.format]) {
    return { ok: false, code: 'extension_mismatch' };
  }

  const maxWidth = options.kind === 'main' ? PHOTO_MAX_WIDTH : THUMBNAIL_MAX_WIDTH;
  if (
    info.width < 1 ||
    info.height < 1 ||
    info.width > maxWidth ||
    info.height > PHOTO_MAX_HEIGHT
  ) {
    return { ok: false, code: 'invalid_dimensions' };
  }
  if (options.square && info.width !== info.height) return { ok: false, code: 'invalid_dimensions' };
  if (hasPositionMetadata(bytes)) return { ok: false, code: 'private_metadata' };
  return { ok: true, info, size: bytes.length };
}

/** Taille maximale d'un fichier du stockage selon son rôle : évite de télécharger un fichier démesuré pour le contrôler. */
export function maxBytesFor(kind: PhotoKind): number {
  return kind === 'main' ? PHOTO_MAX_BYTES : THUMBNAIL_MAX_BYTES;
}
