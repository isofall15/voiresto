import { z } from 'zod';

/**
 * Mot de passe. Règles retenues (la longueur compte plus que la complexité) :
 *  - 10 caractères au moins (la même valeur est réglée dans Supabase Auth : supabase/config.toml en local,
 *    tableau de bord en préproduction et en production) ;
 *  - 72 OCTETS au plus : au-delà, l'algorithme de hachage ignore la suite en silence ;
 *  - ni un seul caractère répété, ni un mot de passe courant ;
 *  - jamais modifié : ni coupé, ni normalisé, ni « nettoyé » (les espaces font partie du mot de passe).
 * Le mot de passe n'est jamais journalisé (voir src/lib/security/redact.ts) ni stocké ailleurs que dans Supabase Auth.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_BYTES = 72;

/** Mots de passe très courants, refusés quelle que soit la casse (liste volontairement courte et locale). */
const COMMON_PASSWORDS = new Set([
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
  'bienvenue1',
]);

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH)
  .refine((value) => new TextEncoder().encode(value).length <= PASSWORD_MAX_BYTES, {
    error: 'too_long',
  })
  .refine((value) => new Set(value).size > 1, { error: 'repeated_character' })
  .refine((value) => !COMMON_PASSWORDS.has(value.toLowerCase()), { error: 'too_common' });

/** Mot de passe et sa confirmation (la confirmation est un contrôle de formulaire : jamais stockée). */
export const passwordWithConfirmationSchema = z
  .strictObject({ password: passwordSchema, confirmPassword: z.string() })
  .refine((value) => value.password === value.confirmPassword, {
    error: 'mismatch',
    path: ['confirmPassword'],
  });
