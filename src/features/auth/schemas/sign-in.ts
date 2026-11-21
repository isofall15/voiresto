import { z } from 'zod';
import { locales } from '@/i18n/config';
import { emailSchema } from '@/lib/validation/email';

/**
 * Schéma de la connexion : la RÉFÉRENCE, appliquée côté serveur par `safeAction` (tout champ inconnu est refusé).
 *
 * Le mot de passe n'est PAS contrôlé comme à l'inscription (solidité, mots courants) : un compte existant a pu être créé
 * avec une règle plus ancienne, et une erreur de règle dirait à un attaquant ce qui est valable. Seuls la présence et une
 * taille raisonnable (contre l'envoi de textes énormes) sont exigées ; le service d'authentification décide.
 *
 * `returnTo` vient de l'adresse de la page de connexion, donc du navigateur : il n'est pas fiable. Il n'est validé ici que
 * comme chaîne courte ; la destination est décidée par `resolveReturnTo` (liste blanche, services/return-to.ts).
 * `locale` est la langue de la page (liste blanche des langues) : destination par défaut, « /{langue}/dashboard ».
 */
export const signInSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1).max(256),
  returnTo: z.string().max(200).optional(),
  locale: z.enum(locales),
});

export type SignInInput = z.output<typeof signInSchema>;
