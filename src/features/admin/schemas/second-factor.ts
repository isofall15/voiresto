import { z } from 'zod';

/**
 * Double authentification (prompt 20) : le navigateur n'envoie que le code à six chiffres. Le facteur concerné est choisi par
 * le serveur parmi ceux du compte connecté : aucun identifiant de facteur ne vient du navigateur.
 */
export const startEnrolmentSchema = z.strictObject({});

export const secondFactorCodeSchema = z.strictObject({
  code: z.string().regex(/^\d{6}$/),
});
