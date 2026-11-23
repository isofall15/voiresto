import 'server-only';
import { loadGeoChainContext } from '@/features/geography/queries/geography-reads';
import {
  chainIssuesToFieldErrors,
  checkGeoChain,
  mapChainToSlots,
  type LocationSlots,
} from '@/features/geography/services/chain';
import { checkPointPlausibility } from '@/features/geography/services/plausibility';
import type { GeoPointWarning } from '@/features/geography/types/geography';
import { ValidationError } from '@/lib/security/errors';
import { createPublicClient } from '@/lib/supabase/public';

/** Délai de la lecture du fuseau du pays : la création d'un restaurant ne doit jamais rester suspendue à la base. */
const READ_TIMEOUT_MS = 10_000;

export type ResolvedLocation = {
  /** Unités réparties dans les colonnes de la table des restaurants. */
  slots: LocationSlots;
  /** Fuseau horaire du pays (celui du restaurant par défaut). */
  timezone: string;
  /** Avertissements de plausibilité du point GPS : jamais un refus. */
  warnings: GeoPointWarning[];
};

/**
 * Revalide côté serveur le lieu d'un restaurant avec l'ÉTAT COURANT de la base (le navigateur n'est jamais cru) : la chaîne
 * géographique (chaque unité appartient au pays et au parent choisis, niveaux obligatoires du pays présents, aucun niveau
 * inexistant imposé), puis la répartition dans les colonnes de la table, le fuseau du pays et la plausibilité du point.
 * Lève `ValidationError` avec des CODES par champ (`countryId`, `unitIds.<position>`, `level.<code>`, `manualLocality`).
 */
export async function resolveRestaurantLocation(input: {
  countryId: string;
  unitIds: readonly string[];
  manualLocality: string | null;
  latitude: number;
  longitude: number;
}): Promise<ResolvedLocation> {
  const { context, bounds } = await loadGeoChainContext(input.countryId, input.unitIds);

  const issues = checkGeoChain(
    { countryId: input.countryId, unitIds: input.unitIds, manualLocality: input.manualLocality },
    context,
  );
  if (issues.length > 0) throw new ValidationError(chainIssuesToFieldErrors(issues));

  const mapped = mapChainToSlots(input.unitIds, context);
  // Un niveau du pays sans correspondance avec ceux du cahier ne peut pas être enregistré : refusé, jamais ignoré en silence.
  if (!mapped.ok) throw new ValidationError({ unitIds: ['unmapped_level'] });

  const { data, error } = await createPublicClient()
    .from('countries')
    .select('default_timezone')
    .eq('id', input.countryId)
    .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
    .maybeSingle();
  if (error) throw new Error(`Lecture du fuseau du pays impossible (code ${error.code})`);
  if (!data) throw new ValidationError({ countryId: ['country_unknown'] });

  return {
    slots: mapped.slots,
    timezone: data.default_timezone,
    warnings: checkPointPlausibility(
      { latitude: input.latitude, longitude: input.longitude },
      bounds,
    ),
  };
}
