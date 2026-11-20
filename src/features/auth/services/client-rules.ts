import { passwordProblems, type PasswordProblem } from '@/lib/validation/password-rules';
import { E164_PATTERN, normalizePhoneInput } from '@/lib/validation/phone-rules';

/**
 * Validation INSTANTANÉE de l'inscription dans le navigateur : pur confort (l'utilisateur voit l'erreur sans attendre le
 * serveur). Jamais une protection : la référence est le schéma Zod du serveur (schemas/sign-up.ts), qui revalide
 * tout. Ce fichier n'importe pas Zod (le navigateur ne l'embarque pas) ; un test compare ses décisions à celles du
 * schéma serveur sur une même table de cas.
 */

export type SignUpField = 'fullName' | 'email' | 'phone' | 'password' | 'confirmPassword';

export type SignUpValues = Record<SignUpField, string>;

/** Code de problème d'un champ ; le texte affiché est choisi par `fieldMessageKey` (field-messages.ts). */
export type FieldProblem =
  | 'required'
  | 'too_long'
  | 'invalid_characters'
  | 'invalid_email'
  | 'invalid_phone'
  | 'phone_dial_required'
  | 'mismatch'
  | PasswordProblem;

export type SignUpErrors = Partial<Record<SignUpField, FieldProblem>>;

/** Nom : espaces superflus réduits (même normalisation que le serveur) ; 1 à 120 caractères, sans caractère de contrôle. */
export function normalizeFullName(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

const CONTROL_CHARACTERS = /[\p{Cc}\p{Zl}\p{Zp}]/u;
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validateFullName(value: string): FieldProblem | undefined {
  const name = normalizeFullName(value);
  if (name.length === 0) return 'required';
  if (name.length > 120) return 'too_long';
  if (CONTROL_CHARACTERS.test(name)) return 'invalid_characters';
  return undefined;
}

export function validateEmail(value: string): FieldProblem | undefined {
  const email = value.trim();
  if (email.length === 0) return 'required';
  if (email.length > 254 || !EMAIL_SHAPE.test(email)) return 'invalid_email';
  return undefined;
}

/**
 * Contexte du champ téléphone : l'indicatif choisi dans la liste des pays (vide : aucun) et la présence de cette liste.
 * Sans liste (lecture des pays impossible), le champ reste libre et le numéro se tape avec son « + ».
 */
export type PhoneContext = { dialCode: string; hasDialList: boolean };

const NO_DIAL_LIST: PhoneContext = { dialCode: '', hasDialList: false };

/** Vrai pour un numéro saisi déjà au format international (« + » ou « 00 » au début) : l'indicatif de la liste est alors inutile. */
function isInternational(raw: string): boolean {
  return /^(\+|00)/.test(raw);
}

/**
 * Numéro envoyé au serveur : « + », indicatif de la liste, chiffres du numéro (séparateurs usuels retirés). Un numéro déjà
 * international est envoyé tel quel ; sans indicatif choisi, la saisie est envoyée telle quelle (le serveur la refusera si
 * elle n'est pas internationale). Champ vide : chaîne vide (téléphone facultatif).
 */
export function buildPhone(national: string, dialCode: string): string {
  const raw = national.trim();
  if (raw.length === 0) return '';
  if (isInternational(raw) || dialCode.length === 0) return raw;
  return `+${dialCode}${raw.replace(/[\s().-]/g, '')}`;
}

/**
 * Le téléphone est facultatif : vide, il est valide. Sinon : format international une fois l'indicatif ajouté. Avec une liste
 * d'indicatifs, un numéro national sans indicatif choisi demande de le choisir.
 */
export function validatePhone(
  value: string,
  context: PhoneContext = NO_DIAL_LIST,
): FieldProblem | undefined {
  const raw = value.trim();
  if (raw.length === 0) return undefined;
  if (context.hasDialList && context.dialCode.length === 0 && !isInternational(raw)) {
    return 'phone_dial_required';
  }
  const phone = buildPhone(raw, context.dialCode);
  return E164_PATTERN.test(normalizePhoneInput(phone)) ? undefined : 'invalid_phone';
}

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
