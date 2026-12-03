/**
 * Choix du message à afficher pour un problème de champ. Deux sources parlent ici : la validation instantanée du
 * navigateur (client-rules.ts) et les réponses du serveur (codes de problème de Zod, ou codes personnalisés comme
 * « no_digit » ou « too_weak »). Les deux sont ramenées au même ensemble de clés de traduction
 * (`auth.errors.field.*`), pour que l'utilisateur lise le même message quelle que soit l'origine du problème.
 */

export type FieldMessageKey =
  | 'required'
  | 'fullNameTooLong'
  | 'fullNameInvalid'
  | 'emailInvalid'
  | 'phoneInvalid'
  | 'phoneDialRequired'
  | 'passwordTooShort'
  | 'passwordNoLetter'
  | 'passwordNoDigit'
  | 'passwordTooLong'
  | 'passwordRepeated'
  | 'passwordCommon'
  | 'passwordWeak'
  | 'passwordSameAsCurrent'
  | 'passwordSecondFactor'
  | 'passwordMismatch'
  | 'currentPasswordIncorrect'
  | 'invalid';

/** Clé du message pour le problème `code` du champ `field` (jamais la valeur saisie). */
export function fieldMessageKey(field: string, code: string): FieldMessageKey {
  if (code === 'required' || code === 'invalid_type') return 'required';
  if (code === 'mismatch') return 'passwordMismatch';

  switch (field) {
    case 'fullName':
      if (code === 'too_small') return 'required';
      if (code === 'too_long' || code === 'too_big') return 'fullNameTooLong';
      return 'fullNameInvalid';
    case 'email':
      return code === 'too_small' ? 'required' : 'emailInvalid';
    case 'phone':
      return code === 'phone_dial_required' ? 'phoneDialRequired' : 'phoneInvalid';
    case 'password':
      switch (code) {
        case 'too_small':
          return 'passwordTooShort';
        case 'no_letter':
          return 'passwordNoLetter';
        case 'no_digit':
          return 'passwordNoDigit';
        case 'too_long':
        case 'too_big':
          return 'passwordTooLong';
        case 'repeated_character':
          return 'passwordRepeated';
        case 'too_common':
          return 'passwordCommon';
        case 'too_weak':
          return 'passwordWeak';
        case 'same_as_current':
          return 'passwordSameAsCurrent';
        case 'second_factor_required':
          return 'passwordSecondFactor';
        default:
          return 'invalid';
      }
    case 'currentPassword':
      return code === 'incorrect' ? 'currentPasswordIncorrect' : 'required';
    case 'confirmPassword':
      return 'required';
    default:
      return 'invalid';
  }
}
