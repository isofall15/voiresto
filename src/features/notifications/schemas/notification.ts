import { z } from 'zod';
import { uuidSchema } from '@/lib/validation';

/**
 * Marquer UNE notification comme lue : le navigateur n'envoie que son identifiant. Tout champ en plus est refusé (schéma strict) ;
 * le propriétaire de la ligne n'est jamais lu dans l'entrée : il vient de la session et de la RLS.
 */
export const markNotificationReadSchema = z.strictObject({ id: uuidSchema });

/** Actions sans entrée (tout marquer comme lu, lire le compteur) : un objet vide, strict. */
export const emptyInputSchema = z.strictObject({});
