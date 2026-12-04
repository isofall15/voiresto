import type { PublicRestaurantSnapshot } from '@/features/public-pages/types/public-pages';
import type { Locale } from '@/i18n/config';
import { loadRestaurantPosition } from '../queries/load-restaurant-position';
import { restaurantJsonLd } from '../services/json-ld';
import { publicOrigin } from '../services/page-seo';
import { restaurantImageUrl } from '../services/restaurant-images';
import { JsonLd } from './JsonLd';

/** Données structurées de la page d'un restaurant (composant serveur). */
export async function RestaurantJsonLd({ restaurant, locale }: { restaurant: PublicRestaurantSnapshot; locale: Locale }) {
  const origin = publicOrigin();
  const data = restaurantJsonLd({
    origin,
    locale,
    restaurant,
    position: await loadRestaurantPosition(restaurant.slug),
    imageUrl: restaurantImageUrl(origin, restaurant),
  });
  return <JsonLd data={data} />;
}
