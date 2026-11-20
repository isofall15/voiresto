import { z } from 'zod';

/**
 * Identifiants. Un identifiant mal formé n'atteint jamais la base : il est refusé ici, avec la même réponse qu'une
 * ressource inexistante (docs/security.md, section 3).
 */

/** Identifiant uuid (versions 1 à 8), normalisé en minuscules. */
export const uuidSchema = z.string().trim().toLowerCase().pipe(z.uuid());

/**
 * Identifiant d'URL (« slug ») d'un restaurant : minuscules, chiffres et tirets isolés, 3 à 80 caractères. Même règle
 * que la contrainte `restaurants_slug_check` de la base.
 */
export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
