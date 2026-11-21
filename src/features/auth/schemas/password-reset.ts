import { z } from 'zod';
import { TURNSTILE_TOKEN_MAX_LENGTH } from '@/lib/security/turnstile';
import { emailSchema } from '@/lib/validation/email';
import { passwordSchema } from '@/lib/validation/password';
import { verifyEmailSchema } from './verify-email';

/**
 * Schémas de la récupération et de la modification du mot de passe (prompt 12) : la RÉFÉRENCE, appliquée côté serveur par
 * `safeAction` (tout champ inconnu est refusé). Le navigateur valide les mêmes règles pour le confort
 * (services/client-rules.ts, sans Zod) ; l'adresse e-mail à vérifier, elle, ne vient JAMAIS du navigateur après la demande
 * (cookie signé : password-reset-state.ts).
 */

/**
 * Demande d'un code : l'adresse e-mail, le champ piège et, seulement si le serveur l'a exigé, le jeton du défi.
 *
 * `website` est le champ PIÈGE (« honeypot ») : invisible et inaccessible pour une personne (hors écran, hors de l'ordre de
 * tabulation, caché des lecteurs d'écran), qu'un robot qui remplit tous les champs complète. Il doit rester vide ; sa valeur
 * n'est jamais journalisée. Le schéma l'accepte (longueur bornée) pour que la réponse à un robot ne le renseigne pas : le
 * refus est décidé par le traitement (réponse uniforme, aucun e-mail).
 */
export const requestPasswordResetSchema = z.strictObject({
  email: emailSchema,
  website: z.string().max(200).optional(),
  captchaToken: z.string().min(1).max(TURNSTILE_TOKEN_MAX_LENGTH).optional(),
});

export type RequestPasswordResetInput = z.output<typeof requestPasswordResetSchema>;

/** Code à six chiffres reçu par e-mail : la même règle que la vérification de l'adresse à l'inscription. */
export const resetCodeSchema = verifyEmailSchema;

/**
 * Nouveau mot de passe (après un code valide) et sa confirmation : les mêmes règles qu'à l'inscription. Le mot de passe
 * n'est jamais modifié, coupé ni normalisé.
 */
export const newPasswordSchema = z
  .strictObject({
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    error: 'mismatch',
    path: ['confirmPassword'],
  });

/**
 * Modification depuis « Mon profil » : le mot de passe ACTUEL (présence et taille raisonnable seulement : le service
 * d'authentification décide, une règle de solidité dirait à un attaquant ce qui est valable), le nouveau mot de passe (mêmes
 * règles qu'à l'inscription) et sa confirmation. Un nouveau mot de passe identique à l'ancien est refusé.
 */
export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1).max(256),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    error: 'mismatch',
    path: ['confirmPassword'],
  })
  .refine((value) => value.password !== value.currentPassword, {
    error: 'same_as_current',
    path: ['password'],
  });

export type ChangePasswordInput = z.output<typeof changePasswordSchema>;
