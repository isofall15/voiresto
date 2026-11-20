import { z } from 'zod';
import { emailSchema } from '@/lib/validation/email';
import { passwordSchema } from '@/lib/validation/password';
import { e164Schema } from '@/lib/validation/phone';

/**
 * Schéma de l'inscription : la RÉFÉRENCE, appliquée côté serveur par `safeAction` (tout champ inconnu est refusé). Les
 * champs reprennent ceux de la table `profiles` (nom complet, e-mail, téléphone) plus le mot de passe et sa
 * confirmation, qui n'existent que dans Supabase Auth ou dans le formulaire et ne sont jamais stockés dans `profiles`.
 *
 * Le navigateur valide les mêmes règles pour le confort (src/features/auth/services/client-rules.ts) ; un test
 * compare les deux sur une même table de cas.
 */

/** Nom complet : espaces superflus réduits, 1 à 120 caractères, sans caractère de contrôle (contrainte de la base). */
export const fullNameSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, ' ').trim())
  .pipe(
    z
      .string()
      .min(1)
      .max(120)
      .refine((value) => !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value), { error: 'invalid_characters' }),
  );

/** Téléphone facultatif : absent, nul ou vide = aucun ; sinon format international E.164 (séparateurs tolérés). */
export const optionalPhoneSchema = z.preprocess(
  (value) =>
    value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value,
  e164Schema.optional(),
);

export const signUpSchema = z
  .strictObject({
    fullName: fullNameSchema,
    email: emailSchema,
    phone: optionalPhoneSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    error: 'mismatch',
    path: ['confirmPassword'],
  });

export type SignUpInput = z.output<typeof signUpSchema>;
