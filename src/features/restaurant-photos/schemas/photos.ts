import { z } from 'zod';
import { uuidSchema } from '@/lib/validation/identifiers';
import { MAX_PHOTOS_PER_RESTAURANT, PHOTO_FORMATS } from '../services/photo-rules';

/**
 * Schémas des actions sur les photos : stricts, sans aucun champ que le serveur doit décider lui-même. Le navigateur n'envoie
 * JAMAIS un nom de fichier, un chemin du stockage, un type, une taille ni un identifiant de propriétaire : le serveur génère les
 * chemins (`prepareRestaurantPhotoUploadAction`), puis relit les fichiers. Le navigateur annonce seulement le FORMAT de chaque
 * image préparée (WebP, ou JPEG pour un navigateur qui ne sait pas produire du WebP).
 */

export const prepareUploadSchema = z.strictObject({
  restaurantId: uuidSchema,
  files: z
    .array(z.strictObject({ format: z.enum(PHOTO_FORMATS) }))
    .min(1)
    .max(MAX_PHOTOS_PER_RESTAURANT),
});

/** L'emplacement rendu par le serveur à la préparation (signé : une valeur modifiée ou périmée est refusée). */
export const registerPhotoSchema = z.strictObject({
  restaurantId: uuidSchema,
  slot: z.string().min(1).max(1000),
});

export const photoTargetSchema = z.strictObject({
  restaurantId: uuidSchema,
  photoId: uuidSchema,
});

/** Nouvel ordre : tous les identifiants des photos du restaurant, une fois chacun (revérifié contre la base). */
export const reorderPhotosSchema = z.strictObject({
  restaurantId: uuidSchema,
  photoIds: z
    .array(uuidSchema)
    .min(1)
    .max(MAX_PHOTOS_PER_RESTAURANT)
    .refine((ids) => new Set(ids).size === ids.length, { error: 'duplicate' }),
});
