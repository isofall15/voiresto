import {
  PHOTO_MAX_BYTES,
  PHOTO_MAX_WIDTH,
  PHOTO_TARGET_BYTES,
  THUMBNAIL_MAX_BYTES,
  THUMBNAIL_MAX_WIDTH,
  type PhotoFormat,
} from './photo-rules';

/**
 * Préparation des photos DANS LE NAVIGATEUR, avant l'envoi (réseaux faibles : jamais une photo de téléphone de plusieurs
 * Mio) : redimensionnement (1 200 px de large au plus, miniature de 400 px) et conversion en WebP, avec un objectif de poids
 * inférieur à 200 Kio. Sans bibliothèque : l'API native du navigateur (décodage, canvas) fait tout. Le ré-encodage par le
 * canvas supprime aussi les métadonnées de l'image (position GPS de la prise de vue comprise).
 *
 * Si le navigateur ne sait pas encoder du WebP (le canvas renvoie alors du PNG), l'image est encodée en JPEG : le serveur accepte
 * les deux. Le contrôle du serveur reste la référence : il relit les fichiers et refuse tout ce qui dépasse.
 */

/** Image décodée : dimensions réelles et poignée opaque que le codec sait redessiner. */
export type DecodedImage = { width: number; height: number; handle: unknown };

/** Passage du navigateur : décoder un fichier, puis encoder une version redimensionnée. Remplaçable dans les tests. */
/** Zone carrée de l'image source à garder (photos des menus, ratio 1:1) : coin haut gauche et côté, en pixels. */
export type SquareCrop = { x: number; y: number; size: number };

export type ImageCodec = {
  decode(file: Blob): Promise<DecodedImage>;
  /** Encode l'image à la taille demandée ; `null` si l'encodage échoue. Le type du résultat peut différer du type demandé. */
  encode(
    image: DecodedImage,
    width: number,
    height: number,
    type: 'image/webp' | 'image/jpeg',
    quality: number,
    crop?: SquareCrop,
  ): Promise<Blob | null>;
  release?(image: DecodedImage): void;
};

export type OptimizedImage = { main: Blob; thumbnail: Blob; format: PhotoFormat };

/** Le fichier n'est pas une image que le navigateur sait lire. */
export class ImageReadError extends Error {
  constructor() {
    super('Image illisible');
    this.name = 'ImageReadError';
  }
}

/** Même après réduction, l'image dépasse la limite du serveur. */
export class ImageTooLargeError extends Error {
  constructor() {
    super('Image trop lourde après réduction');
    this.name = 'ImageTooLargeError';
  }
}

/** Qualités essayées, de la plus belle à la plus légère ; puis, si le poids reste trop haut, des tailles réduites. */
const QUALITIES = [0.82, 0.72, 0.62, 0.52, 0.42] as const;
const SHRINK_FACTORS = [1, 0.85, 0.7, 0.55] as const;

/** Poids visé pour une miniature de 400 px : bien plus léger que la photo. */
const THUMBNAIL_TARGET_BYTES = 60 * 1024;

/** Dimensions après réduction à `maxWidth` de large (jamais d'agrandissement), proportions conservées. */
export function planDimensions(
  width: number,
  height: number,
  maxWidth: number,
): { width: number; height: number } {
  if (width <= maxWidth) return { width, height };
  const scale = maxWidth / width;
  return { width: maxWidth, height: Math.max(1, Math.round(height * scale)) };
}

type EncodeJob = {
  codec: ImageCodec;
  image: DecodedImage;
  /** Dimensions de la zone gardée (l'image entière, ou le carré rogné). */
  area: { width: number; height: number };
  crop?: SquareCrop | undefined;
  type: 'image/webp' | 'image/jpeg';
  maxWidth: number;
  targetBytes: number;
  hardLimit: number;
};

/** Essaie des qualités puis des tailles décroissantes jusqu'à l'objectif de poids ; garde le plus léger à défaut. */
async function encodeWithinBudget(job: EncodeJob): Promise<Blob> {
  const start = planDimensions(job.area.width, job.area.height, job.maxWidth);
  let lightest: Blob | null = null;

  for (const factor of SHRINK_FACTORS) {
    const width = Math.max(1, Math.round(start.width * factor));
    const height = Math.max(1, Math.round(start.height * factor));
    for (const quality of QUALITIES) {
      const blob = await job.codec.encode(job.image, width, height, job.type, quality, job.crop);
      if (!blob || blob.size === 0) continue;
      if (blob.size <= job.targetBytes) return blob;
      if (!lightest || blob.size < lightest.size) lightest = blob;
    }
  }
  if (!lightest || lightest.size > job.hardLimit) throw new ImageTooLargeError();
  return lightest;
}

/** Prépare une photo (1 200 px, WebP) et sa miniature (400 px) ; lève `ImageReadError` ou `ImageTooLargeError`. */
export async function optimizeImage(
  file: Blob,
  codec: ImageCodec,
  options: { square?: boolean } = {},
): Promise<OptimizedImage> {
  let image: DecodedImage;
  try {
    image = await codec.decode(file);
  } catch {
    throw new ImageReadError();
  }
  if (!(image.width > 0 && image.height > 0)) throw new ImageReadError();

  // Photo de menu (ratio 1:1) : le plus grand carré centré est gardé ; sinon l'image entière.
  const side = Math.min(image.width, image.height);
  const crop: SquareCrop | undefined = options.square
    ? { x: Math.floor((image.width - side) / 2), y: Math.floor((image.height - side) / 2), size: side }
    : undefined;
  const area = crop ? { width: side, height: side } : { width: image.width, height: image.height };

  try {
    // Format : WebP si le navigateur sait l'encoder (le canvas renvoie sinon du PNG), JPEG à défaut.
    const probe = await codec.encode(
      image,
      Math.min(area.width, 64),
      Math.min(area.height, 64),
      'image/webp',
      0.8,
      crop,
    );
    const type = probe?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const format: PhotoFormat = type === 'image/webp' ? 'webp' : 'jpg';

    const main = await encodeWithinBudget({
      codec,
      image,
      area,
      crop,
      type,
      maxWidth: PHOTO_MAX_WIDTH,
      targetBytes: PHOTO_TARGET_BYTES,
      hardLimit: PHOTO_MAX_BYTES,
    });
    const thumbnail = await encodeWithinBudget({
      codec,
      image,
      area,
      crop,
      type,
      maxWidth: THUMBNAIL_MAX_WIDTH,
      targetBytes: THUMBNAIL_TARGET_BYTES,
      hardLimit: THUMBNAIL_MAX_BYTES,
    });
    return { main, thumbnail, format };
  } finally {
    codec.release?.(image);
  }
}

/** Codec du navigateur : `createImageBitmap` pour décoder (l'orientation EXIF est appliquée), un canvas pour encoder. */
export const browserCodec: ImageCodec = {
  async decode(file) {
    const bitmap = await createImageBitmap(file);
    return { width: bitmap.width, height: bitmap.height, handle: bitmap };
  },
  async encode(image, width, height, type, quality, crop) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    const bitmap = image.handle as ImageBitmap;
    if (crop) context.drawImage(bitmap, crop.x, crop.y, crop.size, crop.size, 0, 0, width, height);
    else context.drawImage(bitmap, 0, 0, width, height);
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  },
  release(image) {
    (image.handle as ImageBitmap).close();
  },
};
