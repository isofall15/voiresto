// Règles de saisie du navigateur pour la géographie. Ce module ne dépend PAS de Zod : le paquet du navigateur reste léger
// (CLAUDE.md, sections 5 et 7). Ce sont des règles de CONFORT : la référence reste le serveur (schémas Zod de
// `schemas/geography.ts` et `lib/validation/coordinates.ts`). Un test vérifie que les deux écritures donnent les mêmes verdicts.

/** Problème d'une coordonnée saisie ; `out_of_range` devient `out_of_range_latitude` ou `out_of_range_longitude` à l'affichage. */
export type CoordinateProblem = 'required' | 'invalid_decimal' | 'out_of_range';

const DECIMAL = /^-?\d{1,3}(?:\.\d+)?$/;

/**
 * Lit une coordonnée saisie. La virgule décimale (habitude en français) est acceptée et remplacée par un point ; les autres
 * écritures (notation scientifique, texte, vide) sont refusées. Le résultat est arrondi à 6 décimales (environ 11 cm).
 */
export function parseCoordinate(
  text: string,
  limit: 90 | 180,
): { ok: true; value: number } | { ok: false; problem: CoordinateProblem } {
  const cleaned = text.trim().replace(',', '.');
  if (cleaned === '') return { ok: false, problem: 'required' };
  if (!DECIMAL.test(cleaned)) return { ok: false, problem: 'invalid_decimal' };
  const value = Number(cleaned);
  if (!Number.isFinite(value) || Math.abs(value) > limit)
    return { ok: false, problem: 'out_of_range' };
  return { ok: true, value: Math.round(value * 1e6) / 1e6 };
}

/** Le point (0, 0) est la valeur d'un GPS en échec, en plein océan : refusé comme par le serveur. */
export function isNullIsland(latitude: number, longitude: number): boolean {
  return latitude === 0 && longitude === 0;
}

/** Texte d'une coordonnée pour un champ de saisie (6 décimales au plus, sans zéros inutiles). */
export function formatCoordinate(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}

export const MANUAL_LOCALITY_MIN_LENGTH = 2;
export const MANUAL_LOCALITY_MAX_LENGTH = 120;
const FORBIDDEN_CHARACTERS = /[<>\u0000-\u001f\u007f]/;

/** Même normalisation que le serveur : forme Unicode NFC, espaces superflus supprimés. */
export function normalizeLocalityText(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Problème d'une localité saisie à la main (nul : valable). Le champ vide est valable : la saisie est facultative. */
export function manualLocalityProblem(
  text: string,
): 'too_short' | 'too_long' | 'invalid_characters' | null {
  const value = normalizeLocalityText(text);
  if (value === '') return null;
  if (value.length < MANUAL_LOCALITY_MIN_LENGTH) return 'too_short';
  if (value.length > MANUAL_LOCALITY_MAX_LENGTH) return 'too_long';
  if (FORBIDDEN_CHARACTERS.test(value)) return 'invalid_characters';
  return null;
}

/** Code d'erreur de l'API de géolocalisation du navigateur (GeolocationPositionError.code) → clé du message. */
export function geolocationErrorKey(code: number): 'denied' | 'unavailable' | 'timeout' {
  if (code === 1) return 'denied';
  if (code === 3) return 'timeout';
  return 'unavailable';
}
