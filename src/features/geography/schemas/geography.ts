import { z } from 'zod';
import { coordinatesSchema, latitudeSchema, longitudeSchema } from '@/lib/validation/coordinates';
import { uuidSchema } from '@/lib/validation/identifiers';
import { checkGeoChain } from '../services/chain';
import type { GeoChainContext } from '../types/geography';

/** Nombre maximal d'unités dans une chaîne : les niveaux d'un pays vont de 1 à 10 (contrainte de la base). */
export const MAX_CHAIN_LENGTH = 10;

/**
 * Localité saisie à la main lorsqu'elle manque dans les données (saisie contrôlée complémentaire, cahier 4.2) : texte brut de
 * 2 à 120 caractères, sans `<` ni `>` ni caractère de contrôle. MÊME règle que la contrainte `restaurants_manual_locality_check`
 * de la base ; le texte est normalisé (forme Unicode NFC, espaces superflus supprimés) avant d'être contrôlé. Il est échappé à
 * l'affichage et signalé à la modération (la base pose la date du signalement).
 */
export const MANUAL_LOCALITY_MIN = 2;
export const MANUAL_LOCALITY_MAX = 120;
const FORBIDDEN_CHARACTERS = /[<>\u0000-\u001f\u007f]/;

export function normalizeManualLocality(value: string): string {
  return value.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export const manualLocalitySchema = z
  .string()
  .transform(normalizeManualLocality)
  .pipe(
    z
      .string()
      .min(MANUAL_LOCALITY_MIN, { error: 'too_short' })
      .max(MANUAL_LOCALITY_MAX, { error: 'too_long' })
      .refine((value) => !FORBIDDEN_CHARACTERS.test(value), { error: 'invalid_characters' }),
  );

/**
 * Choix géographique tel que le navigateur l'envoie : le pays, les unités choisies du niveau le plus haut au plus bas
 * (autant que le pays a de niveaux renseignés), et éventuellement une localité saisie. Schéma STRICT : aucun champ inattendu.
 * L'appartenance des identifiants (pays, parent, niveau) se vérifie ensuite avec le contexte lu en base :
 * `createGeoChainSchema`.
 */
export const geoSelectionSchema = z.strictObject({
  countryId: uuidSchema,
  unitIds: z.array(uuidSchema).max(MAX_CHAIN_LENGTH, { error: 'too_big' }),
  // Un champ vide (ou fait d'espaces) vaut « aucune localité saisie » : ce n'est pas une saisie trop courte.
  manualLocality: z
    .preprocess(
      (value) =>
        typeof value === 'string' && normalizeManualLocality(value) === '' ? null : value,
      manualLocalitySchema.nullish(),
    )
    .transform((value) => value ?? null),
});
export type GeoSelectionInput = z.output<typeof geoSelectionSchema>;

/**
 * Schéma de la CHAÎNE HIÉRARCHIQUE : la structure de `geoSelectionSchema`, plus la cohérence avec le contexte lu en base
 * (pays, parents, niveaux). Les problèmes portent un code traduisible dans `message` (« wrong_parent », « wrong_country »,
 * « required_level_missing »...) et pointent l'unité fautive (`unitIds.<position>`). Aucun niveau inexistant n'est imposé.
 */
export function createGeoChainSchema(context: GeoChainContext) {
  return geoSelectionSchema.superRefine((selection, ctx) => {
    for (const issue of checkGeoChain(selection, context)) {
      ctx.addIssue({
        code: 'custom',
        message: issue.code,
        path: issue.index === undefined ? ['unitIds'] : ['unitIds', issue.index],
      });
    }
  });
}

/** Coordonnées GPS du restaurant (bornes, valeurs finies, pas de « Null Island ») : voir `lib/validation/coordinates.ts`. */
export const geoPointSchema = coordinatesSchema;

/** Entrée de la validation d'un emplacement : chaîne géographique et point GPS. */
export const validateLocationSchema = z
  .strictObject({
    countryId: uuidSchema,
    unitIds: z.array(uuidSchema).max(MAX_CHAIN_LENGTH, { error: 'too_big' }),
    manualLocality: geoSelectionSchema.shape.manualLocality,
    latitude: latitudeSchema,
    longitude: longitudeSchema,
  })
  // Même règle que `coordinatesSchema` : le point (0, 0) est la valeur d'un GPS en échec, en plein océan.
  .refine(({ latitude, longitude }) => !(latitude === 0 && longitude === 0), {
    error: 'null_island',
    path: ['latitude'],
  });
export type ValidateLocationInput = z.output<typeof validateLocationSchema>;
