import { z } from 'zod';
import { HIERARCHY_LEVELS } from '@/features/geography/types/geography';
import { locales } from '@/i18n/config';
import { first, lenient, pageNumber, type SearchParams } from '../../schemas/list-params';
import { sanitizeSearch } from '../../users/schemas/user-filters';

/** Zones affichées par page. */
export const UNITS_PAGE_SIZE = 20;
export const NAME_MAX = { country: 100, level: 100, unit: 200 } as const;

/** Un texte court sans caractère de contrôle (la base le vérifie aussi). */
const label = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value), 'control_character');

const id = z.uuid();

export const countryStatusSchema = z.strictObject({ countryId: id, active: z.boolean() });

/** Les cinq langues, toutes obligatoires. */
export const countryNamesSchema = z.strictObject({
  countryId: id,
  names: z.strictObject({
    fr: label(NAME_MAX.country),
    en: label(NAME_MAX.country),
    es: label(NAME_MAX.country),
    pt: label(NAME_MAX.country),
    ar: label(NAME_MAX.country),
  }),
});

/** Au moins un libellé ; une langue sans libellé est omise. */
export const levelSchema = z.strictObject({
  countryId: id,
  levelId: id,
  labels: z
    .partialRecord(z.enum(locales), label(NAME_MAX.level))
    .refine((labels) => Object.keys(labels).length > 0, 'required'),
  hierarchyLevel: z.enum(HIERARCHY_LEVELS).nullable(),
  isRequired: z.boolean(),
});

export const unitSchema = z.strictObject({
  countryId: id,
  unitId: id,
  name: label(NAME_MAX.unit),
  active: z.boolean(),
});

export const newUnitSchema = z.strictObject({
  countryId: id,
  /** Zone parente ; nulle au premier niveau. */
  parentId: id.nullable(),
  levelId: id,
  name: label(NAME_MAX.unit),
});

export type UnitFilters = {
  q?: string | undefined;
  level?: string | undefined;
  /** Zone dont on montre les zones rattachées. */
  parent?: string | undefined;
  page: number;
};

export function parseUnitFilters(params: SearchParams): UnitFilters {
  return {
    q: sanitizeSearch(first(params, 'q')) || undefined,
    level: lenient(id, first(params, 'level')),
    parent: lenient(id, first(params, 'parent')),
    page: pageNumber(params),
  };
}

export type CountryNamesInput = z.input<typeof countryNamesSchema>;
export type LevelInput = z.input<typeof levelSchema>;
