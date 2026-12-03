/**
 * Règles du mot de passe, SANS dépendance (ni Zod, ni rien d'autre) : ce fichier est importé à la fois par le schéma
 * Zod du serveur (password.ts, la référence) et par les formulaires du navigateur (validation instantanée « de
 * confort » et indicateur de solidité), qui ne doivent pas embarquer Zod. Une seule source : les deux côtés ne
 * peuvent pas diverger.
 *
 * Règle (prompt 10) : 8 caractères au moins, dont au moins une lettre et un chiffre ; 72 octets au plus (limite du
 * hachage) ; ni un seul caractère répété, ni un mot de passe courant. Lettres et chiffres au sens de Supabase Auth
 * (`letters_digits`) : A à Z et 0 à 9. Le mot de passe n'est jamais modifié, coupé ni normalisé.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

/** Mots de passe très courants, refusés quelle que soit la casse (liste volontairement courte et locale). */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  'password',
  'password1',
  'motdepasse',
  'motdepasse1',
  'azertyuiop',
  'qwertyuiop',
  '0123456789',
  '1234567890',
  '12345678910',
  '1111111111',
  '0000000000',
  'nearesto123',
  'voiresto123',
  'bienvenue1',
  'azerty123',
  'qwerty123',
  'abcd1234',
  '12345678a',
  'a12345678',
]);

/**
 * Codes des problèmes d'un mot de passe. « too_small » reprend le code de Zod pour une longueur insuffisante : le
 * serveur et le navigateur parlent ainsi de la même manière.
 */
export type PasswordProblem =
  'too_small' | 'too_long' | 'no_letter' | 'no_digit' | 'repeated_character' | 'too_common';

/** Tous les problèmes du mot de passe (liste vide : il respecte la règle). */
export function passwordProblems(value: string): PasswordProblem[] {
  const problems: PasswordProblem[] = [];
  if (value.length < PASSWORD_MIN_LENGTH) problems.push('too_small');
  if (new TextEncoder().encode(value).length > PASSWORD_MAX_BYTES) problems.push('too_long');
  if (!/[A-Za-z]/.test(value)) problems.push('no_letter');
  if (!/[0-9]/.test(value)) problems.push('no_digit');
  if (value.length > 0 && new Set(value).size <= 1) problems.push('repeated_character');
  if (COMMON_PASSWORDS.has(value.toLowerCase())) problems.push('too_common');
  return problems;
}
