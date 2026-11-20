/**
 * Règles de téléphone SANS dépendance (ni Zod, ni rien d'autre) : importées par les schémas Zod du serveur (phone.ts,
 * la référence) et par les formulaires du navigateur (validation instantanée « de confort »), qui ne doivent pas
 * embarquer Zod. Une seule source : les deux côtés ne peuvent pas diverger.
 */

/** Numéro au format international E.164 : « + », puis 7 à 15 chiffres, le premier non nul. */
export const E164_PATTERN = /^\+[1-9][0-9]{6,14}$/;

/** Retire les séparateurs usuels (espaces, points, tirets, parenthèses) et remplace un préfixe « 00 » par « + ». */
export function normalizePhoneInput(value: string): string {
  const compact = value.trim().replace(/[\s().-]/g, '');
  return compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
}
