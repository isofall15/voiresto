import 'server-only';
import sharp from 'sharp';
import { SHARE_IMAGE_SIZE } from './metadata';

/**
 * Image d'aperçu d'un restaurant pour les partages (WhatsApp, Facebook…) : sa photo principale recadrée en 1 200 × 630 px, au
 * format JPEG (lu par toutes les messageries, à la différence du WebP des photos stockées).
 *
 * L'adresse de la photo est signée par le serveur (jamais fournie par le visiteur). Les tailles sont bornées à l'entrée comme à
 * la sortie : certaines messageries ignorent une image trop lourde.
 */

export const SHARE_IMAGE_MAX_BYTES = 300 * 1024;
const SOURCE_MAX_BYTES = 2 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8000;
const QUALITIES = [80, 65, 50];

/** Recadre et compresse ; la qualité baisse tant que le poids dépasse la limite. */
export async function renderShareImage(source: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  let output: Buffer | null = null;
  for (const quality of QUALITIES) {
    output = await sharp(source, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(SHARE_IMAGE_SIZE.width, SHARE_IMAGE_SIZE.height, { fit: 'cover', position: 'centre' })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality, progressive: true })
      .toBuffer();
    if (output.byteLength <= SHARE_IMAGE_MAX_BYTES) break;
  }
  if (!output) throw new Error('Image de partage non produite');
  return Uint8Array.from(output);
}

/**
 * Octets de la photo signée ; nul si elle est introuvable ou trop lourde.
 *
 * Aucune option « cache: 'no-store' » : la route est produite à la demande puis GARDÉE (ISR), et Next.js refuse alors une
 * lecture déclarée sans cache (la route deviendrait dynamique en cours de service, et l'image ne serait jamais produite).
 */
export async function fetchPhoto(url: string): Promise<Uint8Array | null> {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes.byteLength > 0 && bytes.byteLength <= SOURCE_MAX_BYTES ? bytes : null;
}
