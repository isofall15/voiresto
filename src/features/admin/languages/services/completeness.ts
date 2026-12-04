import { flatten } from '../../../../../scripts/lib/messages-shape.mjs';

/**
 * Avancement d'une langue par rapport au français, avec le même aplatissement des textes que le contrôle des traductions
 * (scripts/check-translations.mjs). Un texte absent ou vide est « manquant » : le site affiche alors le français.
 */
export type Completeness = {
  total: number;
  translated: number;
  /** Arrondi vers le bas : « 100 % » n'est affiché que si rien ne manque. */
  percent: number;
  missing: string[];
};

export function completeness(reference: unknown, translation: unknown): Completeness {
  const expected = [...flatten(reference).flat.keys()];
  const actual = flatten(translation).flat;
  const missing = expected.filter((key) => !actual.get(key)?.trim());
  const translated = expected.length - missing.length;
  return {
    total: expected.length,
    translated,
    percent: expected.length === 0 ? 100 : Math.floor((translated * 100) / expected.length),
    missing,
  };
}
