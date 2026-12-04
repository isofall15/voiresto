import { z } from 'zod';
import { locales } from '@/i18n/config';
import { emailSchema } from '@/lib/validation/email';
import { passwordSchema } from '@/lib/validation/password';
import { fullNameSchema, optionalPhoneSchema } from '@/lib/validation/profile-fields';

// Les champs du profil (nom, téléphone) sont partagés avec la modification du profil : src/lib/validation/profile-fields.ts.
export { fullNameSchema, optionalPhoneSchema };

/**
 * Schéma de l'inscription : la RÉFÉRENCE, appliquée côté serveur par `safeAction` (tout champ inconnu est refusé). Les
 * champs reprennent ceux de la table `profiles` (nom complet, e-mail, téléphone) plus le mot de passe et sa
 * confirmation, qui n'existent que dans Supabase Auth ou dans le formulaire et ne sont jamais stockés dans `profiles`.
 *
 * Le navigateur valide les mêmes règles pour le confort (src/features/auth/services/client-rules.ts) ; un test
 * compare les deux sur une même table de cas.
 */

export const signUpSchema = z
  .strictObject({
    fullName: fullNameSchema,
    email: emailSchema,
    phone: optionalPhoneSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
    // Langue des écrans au moment de l'inscription (liste blanche) : elle fixe la langue des e-mails du compte.
    locale: z.enum(locales).optional(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    error: 'mismatch',
    path: ['confirmPassword'],
  });

export type SignUpInput = z.output<typeof signUpSchema>;
