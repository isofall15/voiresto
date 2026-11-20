import { z } from 'zod';
import { OTP_LENGTH } from '../services/otp';

/**
 * Code de vérification : exactement six chiffres, rien d'autre (aucune espace : le formulaire les retire à la saisie
 * et au collage ; le serveur ne « nettoie » rien). L'adresse e-mail n'est PAS dans l'entrée : elle vient du cookie
 * signé de la vérification en cours (voir services/pending-verification.ts).
 */
export const verifyEmailSchema = z.strictObject({
  code: z.string().regex(new RegExp(`^[0-9]{${OTP_LENGTH}}$`)),
});

export type VerifyEmailInput = z.output<typeof verifyEmailSchema>;

/** Renvoi du code : aucune entrée (l'adresse vient du cookie signé). */
export const resendCodeSchema = z.strictObject({});
