import { AD_IMAGE } from '@/features/advertisements/services/placements';
import { readImageInfo } from '@/features/restaurant-photos/services/image-meta';

/**
 * Contrôle d'une bannière à partir de ses octets : taille, type RÉEL (signature, identique à l'extension du chemin que le
 * serveur a fixé ; jamais de SVG, de GIF ni de HTML déguisé) et dimensions d'une bannière 3 sur 1.
 */
export function verifyBanner(bytes: Uint8Array, path: string): boolean {
  if (bytes.length === 0 || bytes.length > AD_IMAGE.maxBytes) return false;

  const info = readImageInfo(bytes);
  const expected = path.endsWith('.webp') ? 'image/webp' : path.endsWith('.jpg') ? 'image/jpeg' : null;
  if (!info || info.type !== expected) return false;

  if (info.width < AD_IMAGE.minWidth || info.width > AD_IMAGE.maxWidth || info.height < 1) return false;
  return Math.abs(info.width / info.height - AD_IMAGE.ratio) < 0.05;
}
