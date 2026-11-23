import { z } from 'zod';
import { PHOTO_FORMATS } from '@/features/restaurant-photos/services/photo-rules';
import { uuidSchema } from '@/lib/validation/identifiers';
import { optionalMultiLineText, singleLineText } from '@/lib/validation/plain-text';
import { MAX_MENUS_PER_CATEGORY } from '../types/menu';
import { TIME_PATTERN, toMinutes } from '../services/times';

/**
 * Schémas des menus : la RÉFÉRENCE, appliquée côté serveur par `safeAction` (tout champ inconnu est refusé : ni le restaurant du
 * menu après sa création, ni la position, ni les chemins de la photo ne se décrivent ici, donc aucun ne peut venir du navigateur).
 * Les champs reprennent les contraintes de `restaurant_menus` et de `menu_categories` ; la base les revérifie.
 */

export const MENU_NAME_MAX = 120;
export const MENU_DESCRIPTION_MAX = 1000;

const timeSchema = z.string().regex(TIME_PATTERN, { error: 'invalid_time' });

/**
 * Horaires d'une catégorie : début et fin sont fournis ensemble (« HH:MM ») ou absents ensemble ; jamais égaux ; une catégorie active
 * a ses horaires. Une fin antérieure au début signifie le lendemain : ce n'est PAS une erreur.
 */
export const updateCategorySchema = z
  .strictObject({
    restaurantId: uuidSchema,
    categoryId: uuidSchema,
    startTime: timeSchema.nullable(),
    endTime: timeSchema.nullable(),
    isActive: z.boolean(),
  })
  .check((context) => {
    const { startTime, endTime, isActive } = context.value;
    const issue = (path: string, message: string) =>
      context.issues.push({ code: 'custom', message, input: context.value, path: [path] });
    if ((startTime === null) !== (endTime === null)) issue(startTime === null ? 'startTime' : 'endTime', 'times_pair');
    else if (startTime !== null && endTime !== null && toMinutes(startTime) === toMinutes(endTime)) {
      issue('endTime', 'same_times');
    }
    if (isActive && (startTime === null || endTime === null)) issue('isActive', 'hours_required');
  });

const menuFields = {
  categoryId: uuidSchema,
  name: singleLineText(MENU_NAME_MAX),
  description: optionalMultiLineText(MENU_DESCRIPTION_MAX),
  isActive: z.boolean(),
};

export const createMenuSchema = z.strictObject({ restaurantId: uuidSchema, ...menuFields });
export const updateMenuSchema = z.strictObject({ restaurantId: uuidSchema, menuId: uuidSchema, ...menuFields });

export const menuTargetSchema = z.strictObject({ restaurantId: uuidSchema, menuId: uuidSchema });

export const setMenuActiveSchema = z.strictObject({
  restaurantId: uuidSchema,
  menuId: uuidSchema,
  isActive: z.boolean(),
});

/** Nouvel ordre : tous les menus de la catégorie, une fois chacun (revérifié contre la base). */
export const reorderMenusSchema = z.strictObject({
  restaurantId: uuidSchema,
  categoryId: uuidSchema,
  menuIds: z
    .array(uuidSchema)
    .min(1)
    .max(MAX_MENUS_PER_CATEGORY)
    .refine((ids) => new Set(ids).size === ids.length, { error: 'duplicate' }),
});

/** Photo d'un menu : le navigateur annonce seulement le format ; les noms de fichiers sont générés par le serveur. */
export const prepareMenuPhotoSchema = z.strictObject({
  restaurantId: uuidSchema,
  menuId: uuidSchema,
  format: z.enum(PHOTO_FORMATS),
});

export const registerMenuPhotoSchema = z.strictObject({
  restaurantId: uuidSchema,
  menuId: uuidSchema,
  slot: z.string().min(1).max(1000),
});
