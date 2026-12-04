import 'server-only';
import type { PublicRestaurantSnapshot } from '@/features/public-pages/types/public-pages';
import { logger } from '@/lib/security/logger';
import { DEFAULT_IMAGE_PATH, SHARE_IMAGE_TYPE } from './metadata';
import { sharePhoto } from './restaurant-images';
import { fetchPhoto, renderShareImage } from './share-image';

/**
 * Réponse de l'image d'aperçu d'un restaurant. Restaurant inéligible ou inexistant : 404, sans rien révéler. Sans photo, ou si
 * la photo ne peut pas être préparée : renvoi vers l'image par défaut du site.
 */
export async function shareImageResponse(restaurant: PublicRestaurantSnapshot | null): Promise<Response> {
  if (!restaurant) return new Response(null, { status: 404 });
  const fallback = () => new Response(null, { status: 307, headers: { Location: DEFAULT_IMAGE_PATH } });

  const url = sharePhoto(restaurant)?.fullUrl;
  if (!url) return fallback();
  try {
    const source = await fetchPhoto(url);
    if (!source) return fallback();
    return new Response(await renderShareImage(source), { headers: { 'Content-Type': SHARE_IMAGE_TYPE } });
  } catch (error) {
    logger.warn('seo.share_image_failed', { reason: error instanceof Error ? error.name : 'unknown' });
    return fallback();
  }
}
