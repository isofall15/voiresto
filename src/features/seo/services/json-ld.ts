import { localizedName } from '@/features/geography/services/localize';
import { buildTelLink } from '@/features/public-pages/services/contact';
import type { PublicPlaceName, PublicRestaurantSnapshot } from '@/features/public-pages/types/public-pages';
import type { Locale } from '@/i18n/config';
import { localizedUrl } from './urls';

/**
 * Données structurées Schema.org d'un restaurant (prompt 24). Module PUR.
 *
 * Seules les informations déjà publiques du restaurant y figurent : nom, description, adresse, position du commerce, téléphone,
 * horaires des services, image et page des menus. Une information absente est OMISE, jamais inventée.
 */

/** Les services sont proposés tous les jours : la plateforme n'enregistre pas de jour de fermeture (même règle que « ouvert maintenant »). */
const EVERY_DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export type RestaurantPosition = { latitude: number; longitude: number };

export type RestaurantJsonLdInput = {
  origin: string;
  locale: Locale;
  restaurant: PublicRestaurantSnapshot;
  position: RestaurantPosition | null;
  imageUrl: string;
};

export function restaurantJsonLd({ origin, locale, restaurant, position, imageUrl }: RestaurantJsonLdInput) {
  const url = localizedUrl(origin, locale, `/restaurants/${restaurant.slug}`);
  const named = (value: PublicPlaceName | null) => (value ? localizedName(value.name, value.translations, locale) : null);
  const { place } = restaurant;

  const locality =
    named(place.locality) ?? restaurant.manualLocality ?? named(place.commune) ?? named(place.arrondissement) ?? named(place.department);
  const telephone = buildTelLink(restaurant.phoneCountryCode, restaurant.phoneNumber)?.replace(/^tel:/, '');
  const hours = restaurant.services
    .filter((service) => service.startTime !== null && service.endTime !== null)
    .map((service) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: EVERY_DAY,
      opens: service.startTime,
      closes: service.endTime,
    }));

  return {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': url,
    url,
    name: restaurant.name,
    ...(restaurant.description ? { description: restaurant.description } : {}),
    image: imageUrl,
    ...(telephone ? { telephone } : {}),
    address: {
      '@type': 'PostalAddress',
      ...(restaurant.neighborhood ? { streetAddress: restaurant.neighborhood } : {}),
      ...(locality ? { addressLocality: locality } : {}),
      ...(named(place.region) ? { addressRegion: named(place.region) } : {}),
      // Le nom du pays du cliché public est son code ISO à deux lettres.
      ...(place.country ? { addressCountry: place.country.name } : {}),
    },
    ...(position ? { geo: { '@type': 'GeoCoordinates', ...position } } : {}),
    ...(hours.length > 0 ? { openingHoursSpecification: hours } : {}),
    hasMenu: localizedUrl(origin, locale, `/restaurants/${restaurant.slug}/menus`),
  };
}

/** Caractères qui ont un sens pour l'analyseur HTML ou JavaScript : écrits en séquences JSON, équivalentes à la lecture. */
const UNSAFE: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/**
 * Texte du bloc « application/ld+json » : aucune saisie d'un restaurateur ne peut fermer la balise ni en ouvrir une autre.
 * Le résultat reste du JSON valide qui se relit à l'identique.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (character) => UNSAFE[character] ?? character);
}
