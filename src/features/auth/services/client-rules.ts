import { passwordProblems, type PasswordProblem } from '@/lib/validation/password-rules';
import {
  validateEmail,
  validateFullName,
  validatePhone,
  type FieldProblem,
  type PhoneContext,
} from '@/lib/validation/client-field-rules';

// Les règles de nom, d'adresse e-mail et de téléphone sont PARTAGÉES avec la modification du profil : elles vivent dans
// src/lib/validation/client-field-rules.ts et sont re-exportées ici (les imports existants restent valables).
export {
  buildPhone,
  normalizeFullName,
  validateEmail,
  validateFullName,
  validatePhone,
  type FieldProblem,
  type PhoneContext,
} from '@/lib/validation/client-field-rules';

/**
 * Validation INSTANTANÉE de l'inscription dans le navigateur : pur confort (l'utilisateur voit l'erreur sans attendre le
 * serveur). Jamais une protection : la référence est le schéma Zod du serveur (schemas/sign-up.ts), qui revalide
 * tout. Ce fichier n'importe pas Zod (le navigateur ne l'embarque pas) ; un test compare ses décisions à celles du
 * schéma serveur sur une même table de cas.
 */

export type SignUpField = 'fullName' | 'email' | 'phone' | 'password' | 'confirmPassword';

export type SignUpValues = Record<SignUpField, string>;

export type SignUpErrors = Partial<Record<SignUpField, FieldProblem>>;

const NO_DIAL_LIST: PhoneContext = { dialCode: '', hasDialList: false };

/** Premier problème du mot de passe, dans l'ordre où il est le plus utile à l'utilisateur. */
export function validatePassword(value: string): FieldProblem | undefined {
  if (value.length === 0) return 'required';
  const problems = passwordProblems(value);
  const order: PasswordProblem[] = [
    'too_small',
    'no_letter',
    'no_digit',
    'too_long',
    'repeated_character',
    'too_common',
  ];
  return order.find((problem) => problems.includes(problem));
}

export function validateConfirmation(
  password: string,
  confirmation: string,
): FieldProblem | undefined {
  if (confirmation.length === 0) return 'required';
  return confirmation === password ? undefined : 'mismatch';
}

/** Tous les problèmes du formulaire (objet vide : rien à signaler). */
export function validateSignUp(
  values: SignUpValues,
  phoneContext: PhoneContext = NO_DIAL_LIST,
): SignUpErrors {
  const found: SignUpErrors = {};
  const checks: Array<[SignUpField, FieldProblem | undefined]> = [
    ['fullName', validateFullName(values.fullName)],
    ['email', validateEmail(values.email)],
    ['phone', validatePhone(values.phone, phoneContext)],
    ['password', validatePassword(values.password)],
    ['confirmPassword', validateConfirmation(values.password, values.confirmPassword)],
  ];
  for (const [field, problem] of checks) {
    if (problem) found[field] = problem;
  }
  return found;
}
