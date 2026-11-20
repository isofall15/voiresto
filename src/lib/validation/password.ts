import { z } from 'zod';
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  passwordProblems,
  type PasswordProblem,
} from './password-rules';

/**
 * Mot de passe : schéma Zod du SERVEUR, qui fait référence. Les règles elles-mêmes sont dans password-rules.ts
 * (sans dépendance, partagé avec les formulaires du navigateur) :
 *  - 8 caractères au moins, dont au moins une lettre et un chiffre (les mêmes valeurs sont réglées dans Supabase
 *    Auth : `minimum_password_length` et `password_requirements = "letters_digits"` dans supabase/config.toml en
 *    local, dans le tableau de bord en préproduction et en production) ;
 *  - 72 OCTETS au plus : au-delà, l'algorithme de hachage ignore la suite en silence ;
 *  - ni un seul caractère répété, ni un mot de passe courant ;
 *  - jamais modifié : ni coupé, ni normalisé, ni « nettoyé » (les espaces font partie du mot de passe).
 * Le mot de passe n'est jamais journalisé (voir src/lib/security/redact.ts) ni stocké ailleurs que dans Supabase Auth.
 *
 * Cette règle remplace celle de la phase 9 (10 caractères au moins, sans exigence de lettre ni de chiffre) : le
 * prompt 10 fixe explicitement « 8 caractères minimum dont une lettre et un chiffre ».
 */
export { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH };

const lacks = (problem: PasswordProblem) => (value: string) =>
  !passwordProblems(value).includes(problem);

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH)
  .refine(lacks('too_long'), { error: 'too_long' })
  .refine(lacks('no_letter'), { error: 'no_letter' })
  .refine(lacks('no_digit'), { error: 'no_digit' })
  .refine(lacks('repeated_character'), { error: 'repeated_character' })
  .refine(lacks('too_common'), { error: 'too_common' });

/** Mot de passe et sa confirmation (la confirmation est un contrôle de formulaire : jamais stockée). */
export const passwordWithConfirmationSchema = z
  .strictObject({ password: passwordSchema, confirmPassword: z.string() })
  .refine((value) => value.password === value.confirmPassword, {
    error: 'mismatch',
    path: ['confirmPassword'],
  });
