import { z } from 'zod';
import { e164Schema } from './phone';

/**
 * Champs du PROFIL partagés par l'inscription (src/features/auth) et la modification du profil (src/features/profile) : une
 * seule définition, donc une seule règle côté serveur. Les champs reprennent ceux de la table `profiles` (nom complet,
 * téléphone) et les contraintes de la base ; la gâchette d'inscription les revalide.
 *
 * Validation côté SERVEUR : le navigateur peut valider pour l'ergonomie, jamais pour la sécurité.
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
