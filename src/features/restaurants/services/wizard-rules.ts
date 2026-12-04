import type { RestaurantDraftData } from '../schemas/restaurant';
import type { RestaurantFormValues, WizardStep } from '../types/restaurant';

/**
 * Règles de l'assistant dans le NAVIGATEUR : validation instantanée « de confort » (l'utilisateur voit l'erreur sans attendre le
 * serveur). Jamais une protection : la référence est le schéma Zod du serveur (`createRestaurantSchema`), qui revalide tout. Ce
 * fichier n'importe pas Zod (le navigateur ne l'embarque pas).
 */

/** Problème d'un champ ; le texte affiché est choisi par le composant (`manageRestaurants.errors.*`). */
export type WizardProblem =
  | 'required'
  | 'too_long'
  | 'invalid'
  | 'invalid_phone'
  | 'phone_dial_required'
  | 'levels_incomplete';

export type WizardField = 'name' | 'description' | 'phone' | 'countryId' | 'neighborhood';

export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 2000;
export const NEIGHBORHOOD_MAX = 120;

const CONTROL_OR_HTML = /[<>\u0000-\u001f\u007f]/;

/** Texte normalisé comme au serveur : espaces superflus réduits. */
export function normalizeText(value: string): string {
  return value.normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Chiffres du numéro national saisi (séparateurs usuels retirés). */
export function nationalDigits(value: string): string {
  return value.trim().replace(/[\s().-]/g, '');
}

/** Contexte du contrôle : indicatif du pays choisi pour le numéro, et état de la liste géographique. */
export type StepContext = { dialCode: string; locationComplete: boolean };

/** Problèmes de l'étape demandée (vide si l'étape est valable). */
export function validateStep(
  step: WizardStep,
  values: RestaurantFormValues,
  context: StepContext,
): Partial<Record<WizardField, WizardProblem>> {
  const problems: Partial<Record<WizardField, WizardProblem>> = {};

  if (step === 1) {
    const name = normalizeText(values.name);
    if (name.length === 0) problems.name = 'required';
    else if (name.length > NAME_MAX) problems.name = 'too_long';
    else if (CONTROL_OR_HTML.test(name)) problems.name = 'invalid';
    if (values.description.length > DESCRIPTION_MAX) problems.description = 'too_long';
  }

  if (step === 2) {
    const digits = nationalDigits(values.phoneNumber);
    if (context.dialCode.length === 0) problems.phone = 'phone_dial_required';
    else if (!/^[0-9]{4,14}$/.test(digits)) problems.phone = digits.length === 0 ? 'required' : 'invalid_phone';
    else if (context.dialCode.length + digits.length < 7 || context.dialCode.length + digits.length > 15) {
      problems.phone = 'invalid_phone';
    }
  }

  if (step === 3) {
    if (values.countryId === '') problems.countryId = 'required';
    else if (!context.locationComplete) problems.countryId = 'levels_incomplete';
    const neighborhood = normalizeText(values.neighborhood);
    if (neighborhood.length === 0) problems.neighborhood = 'required';
    else if (neighborhood.length > NEIGHBORHOOD_MAX) problems.neighborhood = 'too_long';
    else if (CONTROL_OR_HTML.test(neighborhood)) problems.neighborhood = 'invalid';
  }

  return problems;
}

/** Étape qui porte un champ renvoyé en erreur par le serveur (pour y ramener la personne). */
export function stepOfServerField(field: string): WizardStep {
  if (field === 'name' || field === 'description') return 1;
  if (field === 'phoneCountryCode' || field === 'phoneNumber') return 2;
  if (field === 'latitude' || field === 'longitude') return 4;
  return 3;
}

/** Réponses à enregistrer comme brouillon : tout le texte saisi, rien d'autre. */
export function toDraftData(values: RestaurantFormValues): RestaurantDraftData {
  const data: RestaurantDraftData = {
    name: values.name,
    description: values.description,
    phoneNumber: values.phoneNumber,
    unitIds: values.unitIds,
    manualLocality: values.manualLocality,
    neighborhood: values.neighborhood,
    latitude: values.latitude,
    longitude: values.longitude,
  };
  if (/^[A-Z]{2}$/.test(values.phoneCountry)) data.phoneCountry = values.phoneCountry;
  if (values.countryId !== '') data.countryId = values.countryId;
  if (values.primaryLocale) data.primaryLocale = values.primaryLocale;
  return data;
}
