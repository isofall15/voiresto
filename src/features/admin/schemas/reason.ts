import { z } from 'zod';
import { REASON_MAX, REASON_MIN } from './outcomes';

/**
 * Motif obligatoire d'une action d'administration : texte simple, sans balise ni caractère de contrôle (retours à la ligne
 * admis). La base refait le même contrôle (private.require_reason).
 */
export const reasonSchema = z
  .string()
  .max(2000)
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(REASON_MIN)
      .max(REASON_MAX)
      .regex(/^[^<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/),
  );
