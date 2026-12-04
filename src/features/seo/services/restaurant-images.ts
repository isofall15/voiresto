import type { PublicPhoto, PublicRestaurantSnapshot } from '@/features/public-pages/types/public-pages';
import { defaultLocale } from '@/i18n/config';
import { defaultImageUrl } from './metadata';

/** Photo montrée dans les aperçus : la principale, sinon la première. Nulle si aucune n'a d'adresse utilisable. */
export function sharePhoto(restaurant: PublicRestaurantSnapshot): PublicPhoto | null {
  const usable = restaurant.photos.filter((photo) => photo.fullUrl !== null);
  return usable.find((photo) => photo.isPrimary) ?? usable[0] ?? null;
}

/**
 * Adresse STABLE de l'image d'aperçu d'un restaurant : les adresses signées des photos expirent, et les messageries gardent
 * l'adresse longtemps. Une seule image pour toutes les langues. Le paramètre « v » change avec la photo, pour que les messageries
 * relisent la nouvelle. Sans photo : l'image par défaut du site.
 */
export function restaurantImageUrl(origin: string, restaurant: PublicRestaurantSnapshot): string {
  const photo = sharePhoto(restaurant);
  if (!photo) return defaultImageUrl(origin);
  return `${origin}/${defaultLocale}/restaurants/${restaurant.slug}/share-image?v=${photo.id.slice(0, 8)}`;
}
