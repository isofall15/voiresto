import { z } from 'zod';
import { locales } from '@/i18n/config';
import { fullNameSchema, optionalPhoneSchema } from '@/lib/validation/profile-fields';

/**
 * Schéma de la modification du profil : la RÉFÉRENCE, appliquée côté serveur par `safeAction` (tout champ inconnu est refusé).
 * Les champs sont ceux que la base laisse modifier au titulaire (privilèges de colonnes : nom, téléphone, langue). Jamais
 * l'identifiant du compte (c'est celui de la session), l'adresse e-mail (elle dépend du service d'authentification), l'état
 * du compte (`is_active`) ni un rôle : un champ de ce genre envoyé par le navigateur est REFUSÉ, pas ignoré.
 *
 * Le nom et le téléphone suivent les règles de l'inscription (src/lib/validation/profile-fields.ts : une seule définition).
 * La langue préférée est l'une des langues du site (liste blanche).
 */
export const profileUpdateSchema = z.strictObject({
  fullName: fullNameSchema,
  phone: optionalPhoneSchema,
  preferredLocale: z.enum(locales),
});

export type ProfileUpdateInput = z.output<typeof profileUpdateSchema>;
