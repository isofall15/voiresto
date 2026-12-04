import 'server-only';
import { notFound } from 'next/navigation';
import { listRestaurantPhotos } from '@/features/restaurant-photos/queries/photo-views';
import type { PhotoView } from '@/features/restaurant-photos/types/photos';
import { isSupportedLocale, type Locale } from '@/i18n/config';
import { NotFoundError } from '@/lib/security/errors';
import { assertRestaurantOwnership } from '@/lib/security/guards';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import type { RestaurantDetail, SubscriptionStatus } from '../types/restaurant';

/**
 * Fiche d'un restaurant du restaurateur connecté, avec ses photos. Authentifie l'appelant, puis exige qu'il soit propriétaire :
 * un identifiant mal formé, inexistant ou appartenant à un autre répond « introuvable » (page 404), indiscernablement.
 */
export async function loadOwnerRestaurant(
  locale: Locale,
  restaurantId: string,
): Promise<{ restaurant: RestaurantDetail; photos: PhotoView[] }> {
  const auth = await requireUserOrRedirect(locale);
  try {
    await assertRestaurantOwnership(auth, restaurantId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const { data, error } = await auth.supabase
    .from('restaurants')
    .select(
      'id, name, description, primary_locale, status, phone_country_code, phone_number, country_id, region_id, department_id, arrondissement_id, commune_id, locality_id, manual_locality, neighborhood, latitude, longitude, deactivated_by_admin_at, subscriptions(status)',
    )
    .eq('id', restaurantId)
    .eq('owner_id', auth.userId)
    .maybeSingle();
  if (error) throw new Error(`Lecture du restaurant impossible (code ${error.code})`);
  if (!data) notFound();

  const subscription = Array.isArray(data.subscriptions) ? data.subscriptions[0] : data.subscriptions;
  const photos = await listRestaurantPhotos(auth.supabase, restaurantId);

  return {
    restaurant: {
      id: data.id,
      name: data.name,
      description: data.description,
      status: data.status,
      subscriptionStatus: (subscription?.status ?? null) as SubscriptionStatus | null,
      phoneCountryCode: data.phone_country_code,
      phoneNumber: data.phone_number,
      countryId: data.country_id,
      unitIds: [
        data.region_id,
        data.department_id,
        data.arrondissement_id,
        data.commune_id,
        data.locality_id,
      ].filter((id): id is string => id !== null),
      manualLocality: data.manual_locality,
      neighborhood: data.neighborhood,
      latitude: Number(data.latitude),
      longitude: Number(data.longitude),
      ...(data.deactivated_by_admin_at ? { adminHold: true } : {}),
      ...(isSupportedLocale(data.primary_locale ?? '') ? { primaryLocale: data.primary_locale as Locale } : {}),
    },
    photos,
  };
}
