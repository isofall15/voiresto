import 'server-only';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { z } from 'zod';
import { GEOGRAPHY_CACHE_TAG } from '@/features/geography/queries/geography-reads';
import { MENU_PHOTOS_BUCKET } from '@/features/menus/services/menu-photo';
import { normalizeDbTime } from '@/features/menus/services/times';
import { MEAL_SERVICES } from '@/features/menus/types/menu';
import { signStoragePaths } from '@/features/restaurant-photos/queries/photo-views';
import { RESTAURANT_PHOTOS_BUCKET } from '@/features/restaurant-photos/services/register-photo';
import { locales } from '@/i18n/config';
import { isPublicSlug, restaurantPageTag } from '@/lib/cache/restaurant-pages';
import { createPublicClient } from '@/lib/supabase/public';
import {
  PUBLIC_IMAGE_URL_SECONDS,
  PUBLIC_MAX_PHOTOS,
  PUBLIC_REVALIDATE_SECONDS,
  type PublicPlaceName,
  type PublicRestaurantSnapshot,
} from '../types/public-pages';

/**
 * Lecture PUBLIQUE d'un restaurant pour ses pages (restaurant et menus) : le client Supabase PUBLIC (rôle « anon », aucun cookie,
 * donc des pages statiques et mises en cache) et les QUATRE VUES publiques seulement (`public_restaurants`, `public_restaurant_photos`,
 * `public_menu_categories`, `public_restaurant_menus`). Ces vues ne montrent que les restaurants éligibles (actifs, visibles,
 * abonnement actif et non échu) : un restaurant suspendu, expiré, archivé ou inexistant donne le même résultat, `null`, que la page
 * traduit en 404 sans rien révéler de plus.
 *
 * Chaque ligne est validée par un schéma STRICT : une colonne en plus (donc une donnée privée qui apparaîtrait un jour dans une vue)
 * fait échouer la lecture au lieu de partir vers le HTML. Les colonnes sont aussi listées une à une (jamais `select *`), et la
 * position précise du restaurant n'est même pas demandée : la page n'affiche qu'une localisation en texte.
 *
 * Le résultat est mis en cache (cache de données de Next.js) sous l'étiquette « restaurant:<identifiant d'URL> », avec la même
 * étiquette que les pages ISR qui le lisent : `revalidateRestaurantPages` (src/lib/cache/restaurant-pages.ts) régénère les deux.
 * Les adresses d'images sont signées ICI (une seule requête de stockage par seau) pour 24 heures : elles sont donc mises en cache
 * avec le reste et restent valables pendant toute la durée de vie d'une page ISR.
 */

const READ_TIMEOUT_MS = 5000;

const RESTAURANT_COLUMNS =
  'id, slug, name, description, country_id, region_id, department_id, arrondissement_id, commune_id, locality_id, neighborhood, manual_locality, phone_country_code, phone_number, timezone, primary_locale';

const restaurantRow = z.strictObject({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  country_id: z.uuid(),
  region_id: z.uuid().nullable(),
  department_id: z.uuid().nullable(),
  arrondissement_id: z.uuid().nullable(),
  commune_id: z.uuid().nullable(),
  locality_id: z.uuid().nullable(),
  neighborhood: z.string(),
  manual_locality: z.string().nullable(),
  phone_country_code: z.string(),
  phone_number: z.string(),
  timezone: z.string(),
  primary_locale: z.enum(locales).default('fr'),
});

const photoRow = z.strictObject({
  id: z.uuid(),
  storage_path: z.string(),
  thumbnail_path: z.string().nullable(),
  alt_text: z.string(),
  position: z.number().int(),
  is_primary: z.boolean(),
  width: z.number().int(),
  height: z.number().int(),
});

const categoryRow = z.strictObject({
  id: z.uuid(),
  kind: z.enum(MEAL_SERVICES),
  start_time: z.string().nullable(),
  end_time: z.string().nullable(),
});

const menuRow = z.strictObject({
  id: z.uuid(),
  category_id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  photo_path: z.string().nullable(),
  thumbnail_path: z.string().nullable(),
  position: z.number().int(),
});

const unitRow = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  translations: z.record(z.string(), z.unknown()),
});

const countryRow = z.strictObject({
  iso2: z.string(),
  names: z.record(z.string(), z.unknown()),
});

/** Lecture brute, sans cache : voir `loadPublicRestaurant`. Exportée pour les tests. */
export async function readPublicRestaurant(slug: string): Promise<PublicRestaurantSnapshot | null> {
  const client = createPublicClient();
  const signal = () => AbortSignal.timeout(READ_TIMEOUT_MS);

  const found = await client
    .from('public_restaurants')
    .select(RESTAURANT_COLUMNS)
    .eq('slug', slug)
    .abortSignal(signal())
    .maybeSingle();
  if (found.error) throw new Error(`Lecture du restaurant impossible (code ${found.error.code})`);
  if (!found.data) return null;
  const restaurant = restaurantRow.parse(found.data);

  const unitIds = [
    restaurant.region_id,
    restaurant.department_id,
    restaurant.arrondissement_id,
    restaurant.commune_id,
    restaurant.locality_id,
  ].filter((id): id is string => id !== null);

  const [photos, categories, menus, units, country] = await Promise.all([
    client
      .from('public_restaurant_photos')
      .select('id, storage_path, thumbnail_path, alt_text, position, is_primary, width, height')
      .eq('restaurant_id', restaurant.id)
      .order('position', { ascending: true })
      .limit(PUBLIC_MAX_PHOTOS)
      .abortSignal(signal()),
    client
      .from('public_menu_categories')
      .select('id, kind, start_time, end_time')
      .eq('restaurant_id', restaurant.id)
      .abortSignal(signal()),
    client
      .from('public_restaurant_menus')
      .select('id, category_id, name, description, photo_path, thumbnail_path, position')
      .eq('restaurant_id', restaurant.id)
      .order('position', { ascending: true })
      // Quinze menus par service, quatre services (cahier, partie 4.4) : plafond de lecture.
      .limit(60)
      .abortSignal(signal()),
    unitIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : client.from('administrative_regions').select('id, name, translations').in('id', unitIds).abortSignal(signal()),
    client.from('countries').select('iso2, names').eq('id', restaurant.country_id).abortSignal(signal()).maybeSingle(),
  ]);
  for (const result of [photos, categories, menus, units, country]) {
    if (result.error) throw new Error(`Lecture publique impossible (code ${result.error.code})`);
  }

  const photoRows = z.array(photoRow).parse(photos.data);
  const categoryRows = z.array(categoryRow).parse(categories.data);
  const menuRows = z.array(menuRow).parse(menus.data);
  const unitRows = z.array(unitRow).parse(units.data);
  const countryData = country.data ? countryRow.parse(country.data) : null;

  // Adresses signées : une requête par seau (miniatures et photos des restaurants ; miniatures des menus).
  const [photoUrls, menuUrls] = await Promise.all([
    signStoragePaths(
      client,
      RESTAURANT_PHOTOS_BUCKET,
      photoRows.flatMap((photo) => (photo.thumbnail_path ? [photo.storage_path, photo.thumbnail_path] : [photo.storage_path])),
      PUBLIC_IMAGE_URL_SECONDS,
    ),
    signStoragePaths(
      client,
      MENU_PHOTOS_BUCKET,
      menuRows.flatMap((menu) => {
        const path = menu.thumbnail_path ?? menu.photo_path;
        return path ? [path] : [];
      }),
      PUBLIC_IMAGE_URL_SECONDS,
    ),
  ]);

  const place = (id: string | null): PublicPlaceName | null => {
    const unit = id ? unitRows.find((row) => row.id === id) : undefined;
    return unit ? { name: unit.name, translations: unit.translations } : null;
  };

  const menusByCategory = new Map<string, PublicRestaurantSnapshot['services'][number]['menus']>();
  for (const menu of menuRows) {
    const path = menu.thumbnail_path ?? menu.photo_path;
    const list = menusByCategory.get(menu.category_id) ?? [];
    list.push({
      id: menu.id,
      name: menu.name,
      description: menu.description,
      photoUrl: path ? (menuUrls.get(path) ?? null) : null,
    });
    menusByCategory.set(menu.category_id, list);
  }

  return {
    id: restaurant.id,
    slug: restaurant.slug,
    name: restaurant.name,
    description: restaurant.description,
    primaryLocale: restaurant.primary_locale,
    timezone: restaurant.timezone,
    phoneCountryCode: restaurant.phone_country_code,
    phoneNumber: restaurant.phone_number,
    neighborhood: restaurant.neighborhood,
    manualLocality: restaurant.manual_locality,
    place: {
      country: countryData ? { name: countryData.iso2, translations: countryData.names } : null,
      region: place(restaurant.region_id),
      department: place(restaurant.department_id),
      arrondissement: place(restaurant.arrondissement_id),
      commune: place(restaurant.commune_id),
      locality: place(restaurant.locality_id),
    },
    photos: photoRows.map((photo) => ({
      id: photo.id,
      alt: photo.alt_text,
      isPrimary: photo.is_primary,
      position: photo.position,
      width: photo.width,
      height: photo.height,
      thumbnailUrl: photo.thumbnail_path ? (photoUrls.get(photo.thumbnail_path) ?? null) : null,
      fullUrl: photoUrls.get(photo.storage_path) ?? null,
    })),
    services: [...categoryRows]
      .sort((a, b) => MEAL_SERVICES.indexOf(a.kind) - MEAL_SERVICES.indexOf(b.kind))
      .map((category) => ({
        id: category.id,
        kind: category.kind,
        startTime: normalizeDbTime(category.start_time),
        endTime: normalizeDbTime(category.end_time),
        menus: menusByCategory.get(category.id) ?? [],
      })),
  };
}

/**
 * Restaurant public d'après son identifiant d'URL, ou `null` (inexistant, non éligible, ou identifiant d'URL invalide : aucune
 * lecture n'est faite pour un identifiant qui n'a pas le format des identifiants de la plateforme). Dédoublonné pendant une même
 * génération de page (la page et ses métadonnées lisent la même donnée) et mis en cache dix minutes sous l'étiquette du restaurant.
 */
export const loadPublicRestaurant = cache(async (slug: string): Promise<PublicRestaurantSnapshot | null> => {
  if (!isPublicSlug(slug)) return null;
  return unstable_cache(() => readPublicRestaurant(slug), ['public-restaurant', slug], {
    revalidate: PUBLIC_REVALIDATE_SECONDS,
    tags: [restaurantPageTag(slug), GEOGRAPHY_CACHE_TAG],
  })();
});
