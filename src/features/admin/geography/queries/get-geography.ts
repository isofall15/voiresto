import 'server-only';
import { z } from 'zod';
import { localizedName, sortByName } from '@/features/geography/services/localize';
import { HIERARCHY_LEVELS, type HierarchyLevel } from '@/features/geography/types/geography';
import type { Locale } from '@/i18n/config';
import type { DbClient } from '@/lib/security/identity';
import { UNITS_PAGE_SIZE, type UnitFilters } from '../schemas/geography';

/**
 * Lectures de la page « Géographie », avec le client de l'administrateur et SANS cache : on corrige ce qui est en base.
 */
export type AdminCountry = {
  id: string;
  iso2: string;
  name: string;
  names: Partial<Record<Locale, string>>;
  isActive: boolean;
};

export type AdminLevel = {
  id: string;
  depth: number;
  code: string;
  labels: Partial<Record<Locale, string>>;
  hierarchyLevel: HierarchyLevel | null;
  isRequired: boolean;
};

export type AdminUnit = {
  id: string;
  name: string;
  levelId: string;
  parentId: string | null;
  isActive: boolean;
};

export type AdminUnitPage = { units: AdminUnit[]; total: number; page: number; pageCount: number };

const translations = z.record(z.string(), z.string()).catch({});

const countryRow = z.object({
  id: z.string(),
  iso2: z.string(),
  names: translations,
  is_active: z.boolean(),
});

const levelRow = z.object({
  id: z.string(),
  depth: z.number(),
  code: z.string(),
  labels: translations,
  hierarchy_level: z.enum(HIERARCHY_LEVELS).nullable(),
  is_required: z.boolean(),
});

const unitRow = z.object({
  id: z.string(),
  name: z.string(),
  level_id: z.string(),
  parent_id: z.string().nullable(),
  is_active: z.boolean(),
});

const COUNTRY_COLUMNS = 'id, iso2, names, is_active';
const UNIT_COLUMNS = 'id, name, level_id, parent_id, is_active';
/** PostgREST : page demandée au-delà du dernier résultat. */
const OUT_OF_RANGE = 'PGRST103';

function toCountry(row: z.infer<typeof countryRow>, locale: Locale): AdminCountry {
  return {
    id: row.id,
    iso2: row.iso2,
    name: localizedName(row.iso2, row.names, locale),
    names: row.names,
    isActive: row.is_active,
  };
}

function toUnit(row: z.infer<typeof unitRow>): AdminUnit {
  return {
    id: row.id,
    name: row.name,
    levelId: row.level_id,
    parentId: row.parent_id,
    isActive: row.is_active,
  };
}

export async function listAdminCountries(supabase: DbClient, locale: Locale): Promise<AdminCountry[]> {
  const { data, error } = await supabase.from('countries').select(COUNTRY_COLUMNS);
  if (error) throw new Error(`Lecture des pays impossible (code ${error.code})`);
  return sortByName(
    z.array(countryRow).parse(data).map((row) => toCountry(row, locale)),
    locale,
  );
}

export async function getAdminCountry(
  supabase: DbClient,
  countryId: string,
  locale: Locale,
): Promise<{ country: AdminCountry; levels: AdminLevel[] } | null> {
  const [country, levels] = await Promise.all([
    supabase.from('countries').select(COUNTRY_COLUMNS).eq('id', countryId).maybeSingle(),
    supabase
      .from('country_admin_levels')
      .select('id, depth, code, labels, hierarchy_level, is_required')
      .eq('country_id', countryId)
      .order('depth', { ascending: true }),
  ]);
  if (country.error) throw new Error(`Lecture du pays impossible (code ${country.error.code})`);
  if (levels.error) throw new Error(`Lecture des niveaux impossible (code ${levels.error.code})`);
  if (!country.data) return null;

  return {
    country: toCountry(countryRow.parse(country.data), locale),
    levels: z
      .array(levelRow)
      .parse(levels.data)
      .map((row) => ({
        id: row.id,
        depth: row.depth,
        code: row.code,
        labels: row.labels,
        hierarchyLevel: row.hierarchy_level,
        isRequired: row.is_required,
      })),
  };
}

/** Une zone de CE pays (pour le fil « zones rattachées à… ») ; nulle si elle n'existe pas ou appartient à un autre pays. */
export async function getAdminUnit(
  supabase: DbClient,
  countryId: string,
  unitId: string,
): Promise<AdminUnit | null> {
  const { data, error } = await supabase
    .from('administrative_regions')
    .select(UNIT_COLUMNS)
    .eq('country_id', countryId)
    .eq('id', unitId)
    .maybeSingle();
  if (error) throw new Error(`Lecture de la zone impossible (code ${error.code})`);
  return data ? toUnit(unitRow.parse(data)) : null;
}

/**
 * Zones d'un pays, 20 par page. Sans recherche ni niveau choisi : les zones rattachées à la zone parente, ou celles du
 * premier niveau.
 */
export async function listAdminUnits(
  supabase: DbClient,
  countryId: string,
  filters: UnitFilters,
): Promise<AdminUnitPage> {
  let query = supabase
    .from('administrative_regions')
    .select(UNIT_COLUMNS, { count: 'exact' })
    .eq('country_id', countryId);
  // Le texte cherché est déjà débarrassé des caractères de motif ; « _ » est échappé à son tour.
  if (filters.q) query = query.ilike('name', `%${filters.q.replaceAll('_', '\\_')}%`);
  if (filters.level) query = query.eq('level_id', filters.level);
  if (filters.parent) query = query.eq('parent_id', filters.parent);
  else if (!filters.q && !filters.level) query = query.is('parent_id', null);

  const start = (filters.page - 1) * UNITS_PAGE_SIZE;
  const { data, error, count } = await query
    .order('name', { ascending: true })
    .order('id', { ascending: true })
    .range(start, start + UNITS_PAGE_SIZE - 1);
  if (error) {
    if (error.code === OUT_OF_RANGE && filters.page > 1) {
      return listAdminUnits(supabase, countryId, { ...filters, page: 1 });
    }
    throw new Error(`Lecture des zones impossible (code ${error.code})`);
  }

  const total = count ?? 0;
  return {
    units: z.array(unitRow).parse(data).map(toUnit),
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / UNITS_PAGE_SIZE)),
  };
}
