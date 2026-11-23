import { z } from 'zod';
import { roundCoordinate } from '@/lib/utils/coordinates';
import { SINGLE_LINE_FORBIDDEN, normalizeSingleLine } from '@/lib/validation/plain-text';
import { uuidSchema } from '@/lib/validation/identifiers';
import {
  SEARCH_NAME_MAX_LENGTH,
  SEARCH_NAME_MIN_LENGTH,
  SEARCH_NEIGHBORHOOD_MAX_LENGTH,
  SEARCH_PAGE_SIZE,
} from '../types/search';

/**
 * Paramètres de l'API publique GET /api/search (docs/security.md, section 25). Tout vient de l'adresse : chaque valeur est une
 * chaîne, jamais fiable. Le schéma est STRICT : un paramètre inconnu est refusé (422), ce qui empêche aussi de fabriquer des
 * adresses différentes pour contourner le cache du réseau de diffusion et frapper la base.
 *
 * Quatre critères : une POSITION (`lat` et `lng`, ou `origin=ip` pour la localisation approximative), un NOM (`q`), une ZONE
 * (`country`, `area`, `neighborhood`). Une POSITION ou une ZONE sont exigées ; le nom les précise mais ne les remplace pas : un nom seul, classé
 * par ordre alphabétique, obligerait la base à trier des dizaines de milliers de restaurants (docs/scalability.md, section 14), et jamais de
 * liste complète de la plateforme.
 */

/** Écriture d'une coordonnée dans l'adresse : décimale simple, 12 décimales au plus (le serveur arrondit à trois). */
const COORDINATE_TEXT = /^-?\d{1,3}(?:\.\d{1,12})?$/;

function position(limit: number) {
  return z
    .string()
    .regex(COORDINATE_TEXT, { error: 'invalid_decimal' })
    .transform(Number)
    .pipe(z.number().min(-limit).max(limit))
    // L'arrondi de la vie privée et du cache : la position précise ne va jamais plus loin que ce schéma.
    .transform((value) => roundCoordinate(value));
}

const nameSchema = z
  .string()
  .transform(normalizeSingleLine)
  .pipe(
    z
      .string()
      .min(SEARCH_NAME_MIN_LENGTH, { error: 'too_short' })
      .max(SEARCH_NAME_MAX_LENGTH)
      .refine((value) => !SINGLE_LINE_FORBIDDEN.test(value), { error: 'invalid_characters' }),
  );

const neighborhoodSchema = z
  .string()
  .transform(normalizeSingleLine)
  .pipe(
    z
      .string()
      .min(2)
      .max(SEARCH_NEIGHBORHOOD_MAX_LENGTH)
      .refine((value) => !SINGLE_LINE_FORBIDDEN.test(value), { error: 'invalid_characters' }),
  );

/** Curseur opaque : caractères d'une valeur signée seulement, longueur bornée (le serveur vérifie la signature ensuite). */
export const MAX_CURSOR_LENGTH = 600;
const cursorSchema = z
  .string()
  .min(1)
  .max(MAX_CURSOR_LENGTH)
  .regex(/^[A-Za-z0-9_.-]+$/, { error: 'invalid_cursor' });

/**
 * Taille de page DEMANDÉE : tout entier positif est accepté et RAMENÉ à dix (le client ne peut jamais obtenir plus) ; une valeur qui
 * n'est pas un entier est refusée.
 */
const pageSizeSchema = z
  .string()
  .regex(/^\d{1,6}$/, { error: 'invalid_page_size' })
  .transform((value) => Math.min(SEARCH_PAGE_SIZE, Math.max(1, Number(value))));

export const searchParamsSchema = z
  .strictObject({
    lat: position(90).optional(),
    lng: position(180).optional(),
    origin: z.literal('ip').optional(),
    q: nameSchema.optional(),
    country: uuidSchema.optional(),
    area: uuidSchema.optional(),
    neighborhood: neighborhoodSchema.optional(),
    cursor: cursorSchema.optional(),
    limit: pageSizeSchema.optional(),
  })
  .check((context) => {
    const value = context.value;
    const issue = (path: string, message: string) =>
      context.issues.push({ code: 'custom', message, input: value, path: [path] });

    // Latitude et longitude vont ensemble.
    if ((value.lat === undefined) !== (value.lng === undefined)) issue('lat', 'position_incomplete');
    // Le point (0, 0) est la valeur d'un GPS en échec, en plein océan : refusé comme pour la position d'un restaurant.
    if (value.lat === 0 && value.lng === 0) issue('lat', 'null_island');
    // La localisation par adresse IP vient des en-têtes de la plateforme : le client ne peut pas fournir ses propres coordonnées.
    if (value.origin !== undefined && value.lat !== undefined) issue('origin', 'origin_conflict');
    // Un quartier n'a de sens qu'à l'intérieur d'une zone choisie.
    if (value.neighborhood !== undefined && value.area === undefined) {
      issue('neighborhood', 'area_required');
    }
    // Une position ou une zone : le nom seul est refusé (« scope_required »), l'absence de tout critère aussi (« criterion_required »).
    const hasPosition = value.lat !== undefined || value.origin !== undefined;
    if (!hasPosition && value.country === undefined && value.area === undefined) {
      issue('_', value.q === undefined ? 'criterion_required' : 'scope_required');
    }
  });

export type SearchParams = z.output<typeof searchParamsSchema>;

