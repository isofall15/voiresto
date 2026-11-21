import 'server-only';
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { defaultLocale, locales, type Locale } from '@/i18n/config';
import { logger } from '@/lib/security/logger';
import { createPublicClient } from '@/lib/supabase/public';
import { localizedLevelLabel, localizedName, sortByName } from '../services/localize';
import {
  HIERARCHY_LEVELS,
  type GeoBounds,
  type GeoChainContext,
  type GeoCountry,
  type GeoLevel,
  type GeoOption,
} from '../types/geography';

/**
 * Lectures PUBLIQUES de la géographie (pays, niveaux d'un pays, enfants d'une unité) : requêtes paramétrées du client
 * Supabase (jamais de SQL construit à la main), rôle « anon » (aucun cookie : les pages et les routes qui les appellent
 * restent mises en cache), colonnes explicitement listées. La base ne lui montre d'ailleurs que les colonnes utiles des
 * subdivisions (privilèges de colonnes de la migration 20261121200000).
 *
 * Ces données changent rarement : chaque lecture est MISE EN CACHE par le cache de données de Next.js (un jour, étiquette
 * « geography » : un import ou une correction l'invalide à la demande avec `revalidateTag('geography')`). Une lecture en
 * échec n'est jamais mémorisée. La validation de chaque ligne est faite AVANT la mise en cache.
 */

/** Durée de validité des listes en cache (secondes) : un jour. */
export const GEOGRAPHY_CACHE_SECONDS = 24 * 60 * 60;
export const GEOGRAPHY_CACHE_TAG = 'geography';

/** Plafond de lignes d'une liste d'enfants (réponses minimales, réseaux lents) ; au-delà, l'incident est journalisé. */
export const MAX_CHILDREN = 1000;

const READ_TIMEOUT_MS = 5000;
/** Délai de la lecture à la construction : personne n'attend, et un poste chargé dépasse 5 secondes. */
const BUILD_READ_TIMEOUT_MS = 30_000;

function signal(): AbortSignal {
  return AbortSignal.timeout(
    process.env.NEXT_PHASE === 'phase-production-build' ? BUILD_READ_TIMEOUT_MS : READ_TIMEOUT_MS,
  );
}

const localeSchema = z.enum(locales);
const hierarchySchema = z.enum(HIERARCHY_LEVELS);

const countryRow = z.object({
  id: z.uuid(),
  iso2: z.string().regex(/^[A-Z]{2}$/),
  names: z.record(z.string(), z.unknown()),
  is_active: z.boolean(),
  default_locale: localeSchema,
});

const levelRow = z.object({
  id: z.uuid(),
  depth: z.number().int().min(1).max(10),
  code: z.string().min(1),
  labels: z.record(z.string(), z.unknown()),
  hierarchy_level: hierarchySchema.nullable(),
  is_required: z.boolean(),
});

const childRow = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  translations: z.record(z.string(), z.unknown()),
  level_id: z.uuid(),
});

const readCountries = unstable_cache(
  async () => {
    const { data, error } = await createPublicClient()
      .from('countries')
      .select('id, iso2, names, is_active, default_locale')
      .abortSignal(signal());
    if (error) throw new Error(`Lecture des pays impossible (code ${error.code})`);
    return z.array(countryRow).parse(data);
  },
  ['geography-countries'],
  { revalidate: GEOGRAPHY_CACHE_SECONDS, tags: [GEOGRAPHY_CACHE_TAG] },
);

const readLevels = unstable_cache(
  async (countryId: string) => {
    const { data, error } = await createPublicClient()
      .from('country_admin_levels')
      .select('id, depth, code, labels, hierarchy_level, is_required')
      .eq('country_id', countryId)
      .order('depth', { ascending: true })
      .abortSignal(signal());
    if (error) throw new Error(`Lecture des niveaux impossible (code ${error.code})`);
    return z.array(levelRow).parse(data);
  },
  ['geography-levels'],
  { revalidate: GEOGRAPHY_CACHE_SECONDS, tags: [GEOGRAPHY_CACHE_TAG] },
);

const readChildren = unstable_cache(
  // Le parent est transmis en texte (« root » : premier niveau) : les arguments d'une lecture en cache sont sérialisés.
  async (countryId: string, parentId: string) => {
    let query = createPublicClient()
      .from('administrative_regions')
      .select('id, name, translations, level_id')
      .eq('country_id', countryId)
      .eq('is_active', true);
    query = parentId === ROOT ? query.is('parent_id', null) : query.eq('parent_id', parentId);
    const { data, error } = await query
      .order('name', { ascending: true })
      .limit(MAX_CHILDREN)
      .abortSignal(signal());
    if (error) throw new Error(`Lecture des unités impossible (code ${error.code})`);
    const rows = z.array(childRow).parse(data);
    if (rows.length >= MAX_CHILDREN)
      logger.warn('geography_children_truncated', { limit: MAX_CHILDREN });
    return rows;
  },
  ['geography-children'],
  { revalidate: GEOGRAPHY_CACHE_SECONDS, tags: [GEOGRAPHY_CACHE_TAG] },
);

const ROOT = 'root';

/**
 * Pays proposés dans la liste, triés par nom dans la langue de la page. Par défaut, seuls les pays OUVERTS (`is_active`) :
 * un pays n'est activé qu'après le contrôle et la relecture de ses données.
 */
export async function listGeoCountries(
  locale: Locale,
  options: { includeInactive?: boolean } = {},
): Promise<GeoCountry[]> {
  const rows = await readCountries();
  const countries = rows
    .filter((row) => options.includeInactive === true || row.is_active)
    .map((row) => ({
      id: row.id,
      iso2: row.iso2,
      name: localizedName(row.iso2, row.names, locale),
    }));
  return sortByName(countries, locale);
}

/** Niveaux administratifs d'un pays, dans l'ordre, avec le nom LOCAL de chaque niveau (voir `GeoLevel`). */
export async function listGeoLevels(countryId: string, locale: Locale): Promise<GeoLevel[]> {
  const [levels, countries] = await Promise.all([readLevels(countryId), readCountries()]);
  const countryLocale =
    countries.find((country) => country.id === countryId)?.default_locale ?? defaultLocale;
  return levels.map((level) => ({
    id: level.id,
    depth: level.depth,
    code: level.code,
    label: localizedLevelLabel(level.labels, locale, countryLocale),
    hierarchyLevel: level.hierarchy_level,
    isRequired: level.is_required,
  }));
}

/**
 * Enfants d'une unité (ou unités du premier niveau si `parentId` est nul), triés par nom dans la langue de la page.
 * Réponse MINIMALE : identifiant, nom et niveau de chaque unité. Un enfant peut être de n'importe quel niveau plus bas
 * (un niveau sans donnée est sauté) : le niveau de chaque unité est dans `levelId`.
 */
export async function listGeoChildren(
  countryId: string,
  parentId: string | null,
  locale: Locale,
): Promise<GeoOption[]> {
  const rows = await readChildren(countryId, parentId ?? ROOT);
  return sortByName(
    rows.map((row) => ({
      id: row.id,
      name: localizedName(row.name, row.translations, locale),
      levelId: row.level_id,
    })),
    locale,
  );
}

const unitRow = z.object({
  id: z.uuid(),
  country_id: z.uuid(),
  parent_id: z.uuid().nullable(),
  level_id: z.uuid(),
  is_active: z.boolean(),
});

const boundsRow = z.object({
  bbox_west: z.number().nullable(),
  bbox_south: z.number().nullable(),
  bbox_east: z.number().nullable(),
  bbox_north: z.number().nullable(),
});

/**
 * Contexte de validation d'une chaîne géographique, lu en base (SANS cache : la validation est faite sur l'état courant) :
 * le pays (et son emprise), ses niveaux et les unités désignées par le navigateur. Les identifiants sont passés au client
 * Supabase comme paramètres (jamais assemblés dans du SQL).
 */
export async function loadGeoChainContext(
  countryId: string,
  unitIds: readonly string[],
): Promise<{ context: GeoChainContext; bounds: GeoBounds | null }> {
  const client = createPublicClient();
  const [country, levels, units] = await Promise.all([
    client
      .from('countries')
      .select('id, bbox_west, bbox_south, bbox_east, bbox_north')
      .eq('id', countryId)
      .abortSignal(signal())
      .maybeSingle(),
    client
      .from('country_admin_levels')
      .select('id, depth, code, hierarchy_level, is_required')
      .eq('country_id', countryId)
      .abortSignal(signal()),
    unitIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : client
          .from('administrative_regions')
          .select('id, country_id, parent_id, level_id, is_active')
          .in('id', [...unitIds])
          .abortSignal(signal()),
  ]);
  if (country.error) throw new Error(`Lecture du pays impossible (code ${country.error.code})`);
  if (levels.error) throw new Error(`Lecture des niveaux impossible (code ${levels.error.code})`);
  if (units.error) throw new Error(`Lecture des unités impossible (code ${units.error.code})`);

  const bounds = country.data ? boundsRow.parse(country.data) : null;
  const hasBounds =
    bounds !== null &&
    bounds.bbox_west !== null &&
    bounds.bbox_south !== null &&
    bounds.bbox_east !== null &&
    bounds.bbox_north !== null;

  return {
    context: {
      country: country.data ? { id: countryId } : null,
      levels: z
        .array(
          levelRow.pick({
            id: true,
            depth: true,
            code: true,
            hierarchy_level: true,
            is_required: true,
          }),
        )
        .parse(levels.data)
        .map((level) => ({
          id: level.id,
          countryId,
          depth: level.depth,
          code: level.code,
          hierarchyLevel: level.hierarchy_level,
          isRequired: level.is_required,
        })),
      units: z
        .array(unitRow)
        .parse(units.data)
        .map((unit) => ({
          id: unit.id,
          countryId: unit.country_id,
          parentId: unit.parent_id,
          levelId: unit.level_id,
          isActive: unit.is_active,
        })),
    },
    bounds: hasBounds
      ? {
          west: bounds.bbox_west as number,
          south: bounds.bbox_south as number,
          east: bounds.bbox_east as number,
          north: bounds.bbox_north as number,
        }
      : null,
  };
}
