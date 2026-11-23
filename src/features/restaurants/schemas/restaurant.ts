import { z } from 'zod';
import { geoSelectionSchema, MAX_CHAIN_LENGTH } from '@/features/geography/schemas/geography';
import { latitudeSchema, longitudeSchema } from '@/lib/validation/coordinates';
import { uuidSchema } from '@/lib/validation/identifiers';
import { dialCodeSchema, nationalNumberSchema } from '@/lib/validation/phone';

/**
 * Schémas du restaurant : la RÉFÉRENCE, appliquée côté serveur par `safeAction` (tout champ inconnu est refusé : ni le
 * propriétaire, ni le statut, ni la visibilité publique, ni une date, ni un identifiant de photo ne se décrivent ici, donc
 * aucun ne peut être envoyé par le navigateur). Les champs reprennent les informations obligatoires du cahier (partie 4.2) et
 * les contraintes de la table `restaurants` ; la base les revérifie.
 *
 * Champs obligatoires : nom, indicatif, numéro, pays, quartier, latitude et longitude. Les niveaux administratifs (région à ville
 * ou village) sont obligatoires SELON LE PAYS : la chaîne est contrôlée avec l'état courant de la base (`checkGeoChain`), qui
 * n'impose jamais un niveau que le pays n'a pas. Facultatifs : description, localité saisie à la main.
 */

export const RESTAURANT_NAME_MAX = 120;
export const RESTAURANT_DESCRIPTION_MAX = 2000;
export const NEIGHBORHOOD_MAX = 120;

/** Texte sur une ligne : forme Unicode NFC, espaces superflus réduits, sans `<`, `>` ni caractère de contrôle (comme la base). */
const SINGLE_LINE_FORBIDDEN = /[<>\u0000-\u001f\u007f]/;
/** Texte sur plusieurs lignes : mêmes interdits, sauf le saut de ligne, le retour chariot et la tabulation. */
const MULTI_LINE_FORBIDDEN = /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export function normalizeSingleLine(value: string): string {
  return value.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function normalizeMultiLine(value: string): string {
  return value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function singleLineText(max: number) {
  return z
    .string()
    .transform(normalizeSingleLine)
    .pipe(
      z
        .string()
        .min(1)
        .max(max)
        .refine((value) => !SINGLE_LINE_FORBIDDEN.test(value), { error: 'invalid_characters' }),
    );
}

/** Description facultative : vide ou absente = aucune ; sinon 2000 caractères au plus, texte brut (jamais de HTML). */
const descriptionSchema = z
  .preprocess(
    (value) => (typeof value === 'string' && normalizeMultiLine(value) === '' ? null : value),
    z
      .string()
      .transform(normalizeMultiLine)
      .pipe(
        z
          .string()
          .max(RESTAURANT_DESCRIPTION_MAX)
          .refine((value) => !MULTI_LINE_FORBIDDEN.test(value), { error: 'invalid_characters' }),
      )
      .nullish(),
  )
  .transform((value) => value ?? null);

const fieldShape = {
  name: singleLineText(RESTAURANT_NAME_MAX),
  description: descriptionSchema,
  // Contact : indicatif (chiffres, sans « + ») et numéro national (chiffres) ; téléphone ET WhatsApp.
  phoneCountryCode: dialCodeSchema,
  phoneNumber: nationalNumberSchema,
  // Lieu : pays, unités choisies du niveau le plus haut au plus bas, localité saisie à la main.
  countryId: uuidSchema,
  unitIds: z.array(uuidSchema).max(MAX_CHAIN_LENGTH, { error: 'too_big' }),
  manualLocality: geoSelectionSchema.shape.manualLocality,
  neighborhood: singleLineText(NEIGHBORHOOD_MAX),
  // Position GPS du restaurant (jamais celle du visiteur).
  latitude: latitudeSchema,
  longitude: longitudeSchema,
};

type CrossFields = { phoneCountryCode: string; phoneNumber: string; latitude: number; longitude: number };

/** Règles qui portent sur plusieurs champs : longueur totale du numéro (E.164 : 7 à 15 chiffres) et point (0, 0) refusé. */
function crossFieldIssues(value: CrossFields): { path: string; message: string }[] {
  const issues: { path: string; message: string }[] = [];
  const total = value.phoneCountryCode.length + value.phoneNumber.length;
  if (total < 7 || total > 15) issues.push({ path: 'phoneNumber', message: 'total_length' });
  if (value.latitude === 0 && value.longitude === 0) {
    issues.push({ path: 'latitude', message: 'null_island' });
  }
  return issues;
}

function applyCrossFieldRules(context: z.core.ParsePayload<CrossFields>) {
  for (const issue of crossFieldIssues(context.value)) {
    context.issues.push({
      code: 'custom',
      message: issue.message,
      input: context.value,
      path: [issue.path],
    });
  }
}

/** Création : les champs de la fiche, rien d'autre. Le propriétaire est celui de la session. */
export const createRestaurantSchema = z.strictObject(fieldShape).check(applyCrossFieldRules);
export type CreateRestaurantInput = z.output<typeof createRestaurantSchema>;

/** Modification : mêmes champs et mêmes validations, plus l'identifiant du restaurant (propriété vérifiée par la garde). */
export const updateRestaurantSchema = z
  .strictObject({ restaurantId: uuidSchema, ...fieldShape })
  .check(applyCrossFieldRules);
export type UpdateRestaurantInput = z.output<typeof updateRestaurantSchema>;

/** Archivage (suppression logique) : la confirmation explicite est un champ OBLIGATOIRE à la valeur vraie. */
export const archiveRestaurantSchema = z.strictObject({
  restaurantId: uuidSchema,
  confirm: z.literal(true, { error: 'confirmation_required' }),
});

/** Suppression définitive (superadministrateur) : même confirmation explicite. */
export const deleteRestaurantSchema = archiveRestaurantSchema;

// ---------------------------------------------------------------------------------------------------------
// Brouillon de l'assistant
// ---------------------------------------------------------------------------------------------------------

function draftText(max: number, multiline = false) {
  const forbidden = multiline ? MULTI_LINE_FORBIDDEN : SINGLE_LINE_FORBIDDEN;
  return z
    .string()
    .max(max)
    .refine((value) => !forbidden.test(value), { error: 'invalid_characters' });
}

/**
 * Réponses déjà données, en TEXTE brut (ce qui a été tapé ou choisi) : tout est facultatif, chaque champ est borné. Le brouillon
 * est revalidé à l'écriture ET à la lecture : une ligne inattendue de la base n'atteint jamais l'interface.
 */
export const restaurantDraftDataSchema = z.strictObject({
  name: draftText(RESTAURANT_NAME_MAX).optional(),
  description: draftText(RESTAURANT_DESCRIPTION_MAX, true).optional(),
  phoneCountry: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  phoneNumber: draftText(30).optional(),
  countryId: z.union([uuidSchema, z.literal('')]).optional(),
  unitIds: z.array(uuidSchema).max(MAX_CHAIN_LENGTH).optional(),
  manualLocality: draftText(200).optional(),
  neighborhood: draftText(NEIGHBORHOOD_MAX).optional(),
  latitude: draftText(24).optional(),
  longitude: draftText(24).optional(),
});
export type RestaurantDraftData = z.output<typeof restaurantDraftDataSchema>;

export const saveRestaurantDraftSchema = z.strictObject({
  step: z.number().int().min(1).max(4),
  data: restaurantDraftDataSchema,
});
export type SaveRestaurantDraftInput = z.output<typeof saveRestaurantDraftSchema>;

/** Effacer le brouillon : aucune donnée à envoyer (le brouillon est celui de la session). */
export const deleteRestaurantDraftSchema = z.strictObject({});
