import type { LocationSlots } from '@/features/geography/services/chain';
import type { Locale } from '@/i18n/config';
import type { TablesUpdate } from '@/lib/supabase/database.types';

/** Champs VALIDÉS de la fiche (sortie des schémas Zod), tels que l'action les reçoit. */
export type RestaurantFieldsInput = {
  name: string;
  description: string | null;
  primaryLocale?: Locale | undefined;
  phoneCountryCode: string;
  phoneNumber: string;
  countryId: string;
  manualLocality: string | null;
  neighborhood: string;
  latitude: number;
  longitude: number;
};

/**
 * Colonnes de la table `restaurants` écrites par le propriétaire : UNIQUEMENT celles que la base lui laisse écrire (privilèges de
 * colonnes). Jamais le propriétaire, le statut, la visibilité, les dates de publication ni de modération : ces champs ne
 * figurent pas dans les schémas et n'ont aucun chemin jusqu'ici. Les colonnes de localisation viennent de la chaîne validée.
 */
export function toRestaurantColumns(
  input: RestaurantFieldsInput,
  slots: LocationSlots,
): Required<
  Pick<
    TablesUpdate<'restaurants'>,
    | 'name'
    | 'description'
    | 'country_id'
    | 'region_id'
    | 'department_id'
    | 'arrondissement_id'
    | 'commune_id'
    | 'locality_id'
    | 'neighborhood'
    | 'manual_locality'
    | 'phone_country_code'
    | 'phone_number'
    | 'latitude'
    | 'longitude'
  >
> &
  Pick<TablesUpdate<'restaurants'>, 'primary_locale'> {
  return {
    name: input.name,
    description: input.description,
    // Absente : la colonne n'est pas écrite (la fiche garde sa langue ; le français à la création).
    ...(input.primaryLocale ? { primary_locale: input.primaryLocale } : {}),
    country_id: input.countryId,
    region_id: slots.regionId,
    department_id: slots.departmentId,
    arrondissement_id: slots.arrondissementId,
    commune_id: slots.communeId,
    locality_id: slots.localityId,
    neighborhood: input.neighborhood,
    manual_locality: input.manualLocality,
    phone_country_code: input.phoneCountryCode,
    phone_number: input.phoneNumber,
    latitude: input.latitude,
    longitude: input.longitude,
  };
}
