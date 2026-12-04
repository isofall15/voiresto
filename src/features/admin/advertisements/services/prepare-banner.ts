import { AD_IMAGE } from '@/features/advertisements/services/placements';

/**
 * Préparation d'une bannière DANS LE NAVIGATEUR : recadrage au centre en 3 sur 1, réduction à 900 × 300, conversion en WebP
 * (JPEG à défaut) aussi légère que possible. Le ré-encodage retire les métadonnées de l'image. Le serveur recontrôle tout.
 */
export type PreparedBanner = { blob: Blob; format: 'webp' | 'jpg' };

export type BannerError = 'unreadable' | 'too_small' | 'too_large';

export type Crop = { x: number; y: number; width: number; height: number };

/** La plus grande zone 3 sur 1 au centre de l'image ; nulle si elle est trop petite pour une bannière lisible. */
export function bannerCrop(width: number, height: number): Crop | null {
  const cropWidth = Math.min(width, Math.round(height * AD_IMAGE.ratio));
  if (cropWidth < AD_IMAGE.minWidth * 2) return null;
  const cropHeight = Math.round(cropWidth / AD_IMAGE.ratio);
  return {
    x: Math.floor((width - cropWidth) / 2),
    y: Math.floor((height - cropHeight) / 2),
    width: cropWidth,
    height: cropHeight,
  };
}

const QUALITIES = [0.82, 0.72, 0.62, 0.5, 0.4];

async function encode(bitmap: ImageBitmap, crop: Crop, type: string, quality: number): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(crop.width, AD_IMAGE.width);
  canvas.height = Math.round(canvas.width / AD_IMAGE.ratio);
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function prepareBanner(file: Blob): Promise<PreparedBanner | BannerError> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return 'unreadable';
  }
  try {
    const crop = bannerCrop(bitmap.width, bitmap.height);
    if (!crop) return 'too_small';

    // Un navigateur qui ne sait pas écrire du WebP rend du PNG : on passe alors au JPEG.
    const probe = await encode(bitmap, crop, 'image/webp', 0.8);
    const type = probe?.type === 'image/webp' ? 'image/webp' : 'image/jpeg';

    let lightest: Blob | null = null;
    for (const quality of QUALITIES) {
      const blob = await encode(bitmap, crop, type, quality);
      if (!blob || blob.size === 0) continue;
      if (!lightest || blob.size < lightest.size) lightest = blob;
      if (blob.size <= AD_IMAGE.targetBytes) break;
    }
    if (!lightest) return 'unreadable';
    if (lightest.size > AD_IMAGE.maxBytes) return 'too_large';
    return { blob: lightest, format: type === 'image/webp' ? 'webp' : 'jpg' };
  } finally {
    bitmap.close();
  }
}
