import { z } from 'zod';

/**
 * Adresse e-mail : espaces retirés, minuscules, 254 caractères au plus, forme « nom@domaine.extension ».
 * Cohérent avec la contrainte `profiles_email_check` de la base ; Zod applique en plus sa propre vérification de
 * forme, plus stricte (caractères permis, longueur des parties). La vérification réelle de l'adresse se fait par le
 * code à six chiffres envoyé par Supabase Auth, jamais par une expression régulière.
 *
 * Validation côté SERVEUR : le navigateur peut valider pour l'ergonomie, jamais pour la sécurité.
 */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
