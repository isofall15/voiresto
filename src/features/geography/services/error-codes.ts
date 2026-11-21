// Codes d'erreur de saisie géographique affichables (clés de `geography.select.errors` et `geography.point.errors`). Un code
// reçu du serveur est contrôlé contre ces listes : un code inattendu ne devient jamais une clé de traduction inexistante.

export const SELECT_ERROR_CODES = [
  'country_unknown',
  'unit_unknown',
  'unit_inactive',
  'unit_duplicate',
  'wrong_country',
  'wrong_parent',
  'level_order',
  'required_level_missing',
  'manual_locality_conflict',
  'too_short',
  'too_long',
  'invalid_characters',
] as const;
export type SelectErrorCode = (typeof SELECT_ERROR_CODES)[number];

/** Code affichable d'une erreur de liste ; un code inconnu devient « ce choix n'existe pas » (le serveur reste la référence). */
export function selectErrorCode(code: string | undefined): SelectErrorCode | undefined {
  if (code === undefined) return undefined;
  return (SELECT_ERROR_CODES as readonly string[]).includes(code)
    ? (code as SelectErrorCode)
    : 'unit_unknown';
}

export const POINT_ERROR_CODES = [
  'required',
  'invalid_decimal',
  'out_of_range_latitude',
  'out_of_range_longitude',
  'null_island',
] as const;
export type PointErrorCode = (typeof POINT_ERROR_CODES)[number];

/**
 * Code affichable d'une erreur de coordonnée, d'après le code du serveur : les codes de bornes de Zod (« too_small »,
 * « too_big ») deviennent « hors bornes » ; un code inconnu devient « nombre invalide ».
 */
export function pointErrorCode(
  field: 'latitude' | 'longitude',
  code: string | undefined,
): PointErrorCode | undefined {
  if (code === undefined) return undefined;
  if (code === 'too_small' || code === 'too_big' || code === 'out_of_range') {
    return field === 'latitude' ? 'out_of_range_latitude' : 'out_of_range_longitude';
  }
  return (POINT_ERROR_CODES as readonly string[]).includes(code)
    ? (code as PointErrorCode)
    : 'invalid_decimal';
}
