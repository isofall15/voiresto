import { z } from 'zod';

/**
 * Numéros de téléphone (téléphone et WhatsApp). Validation LÉGÈRE par expressions régulières, sans bibliothèque de
 * numéros : le format E.164 et les longueurs de la base suffisent à refuser les saisies absurdes, et chaque
 * dépendance coûte du poids et de la maintenance (CLAUDE.md, section 2). Si une bibliothèque devenait nécessaire,
 * seule sa version minimale serait utilisée, uniquement côté serveur.
 *
 * Formats de la base (profiles.phone, restaurants.phone_country_code et phone_number) :
 *  - E.164 complet : « + » puis 7 à 15 chiffres, le premier non nul ;
 *  - indicatif : 1 à 4 chiffres sans « + », le premier non nul ; numéro national : 4 à 14 chiffres ; 7 à 15 au total.
 *
 * Longueurs par pays : la base ne contient pas encore la longueur du numéro national de chaque pays, et aucune
 * donnée n'est inventée. `phoneNumberSchemaFor` accepte donc une table de longueurs fournie par l'appelant (lue en
 * base quand elle existera) ; sans elle, seules les bornes générales ci-dessus s'appliquent.
 */

/** Longueur permise du numéro national pour un indicatif donné. */
export type NationalLengthRules = Record<string, { min: number; max: number }>;

/** Retire les séparateurs usuels (espaces, points, tirets, parenthèses) et remplace un préfixe « 00 » par « + ». */
export function normalizePhoneInput(value: string): string {
  const compact = value.trim().replace(/[\s().-]/g, '');
  return compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
}

const E164 = /^\+[1-9][0-9]{6,14}$/;

/** Numéro au format international E.164 (`+221771234567`), séparateurs usuels acceptés en saisie. */
export const e164Schema = z.string().transform(normalizePhoneInput).pipe(z.string().regex(E164));

/** Indicatif téléphonique du pays : chiffres seulement, sans « + » (`221`). */
export const dialCodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9][0-9]{0,3}$/);

/** Numéro national : chiffres seulement, 4 à 14 chiffres (séparateurs usuels acceptés en saisie). */
export const nationalNumberSchema = z
  .string()
  .transform((value) => value.trim().replace(/[\s().-]/g, ''))
  .pipe(z.string().regex(/^[0-9]{4,14}$/));

/**
 * Téléphone d'un restaurant : indicatif et numéro national, 7 à 15 chiffres au total, et longueur nationale propre
 * au pays si elle est connue (`rules`).
 */
export function phoneNumberSchemaFor(rules: NationalLengthRules = {}) {
  return z
    .strictObject({ dialCode: dialCodeSchema, nationalNumber: nationalNumberSchema })
    .check((context) => {
      const { dialCode, nationalNumber } = context.value;
      const total = dialCode.length + nationalNumber.length;
      if (total < 7 || total > 15) {
        context.issues.push({
          code: 'custom',
          message: 'total_length',
          input: context.value,
          path: ['nationalNumber'],
        });
      }
      const rule = rules[dialCode];
      if (rule && (nationalNumber.length < rule.min || nationalNumber.length > rule.max)) {
        context.issues.push({
          code: 'custom',
          message: 'country_length',
          input: context.value,
          path: ['nationalNumber'],
        });
      }
    });
}

/** Téléphone d'un restaurant avec les seules bornes générales. */
export const phoneNumberSchema = phoneNumberSchemaFor();
