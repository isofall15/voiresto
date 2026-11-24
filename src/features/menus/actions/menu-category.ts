'use server';

import { revalidateRestaurantPagesById } from '@/lib/cache/restaurant-pages';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { updateCategorySchema } from '../schemas/menu';

/**
 * Horaires et activation d'un service de repas (petit déjeuner, déjeuner, goûter, dîner). Les quatre catégories sont créées par la
 * base avec le restaurant ; le restaurateur règle seulement leurs horaires et leur état.
 *
 * Validation côté SERVEUR (schéma strict) : heures « HH:MM » valables, début et fin fournis ensemble, jamais égaux, une catégorie
 * active a ses horaires. Une heure de fin antérieure au début signifie LE LENDEMAIN : c'est accepté, c'est une règle du cahier. La
 * propriété est vérifiée par la garde (`owner`), puis la catégorie doit appartenir à CE restaurant (sinon « introuvable »), puis
 * l'écriture passe par le client de l'utilisateur : la RLS refuse un restaurant suspendu ou archivé.
 */
export const updateMenuCategoryAction = safeAction({
  name: 'menu-category.update',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: updateCategorySchema,
  handler: async ({ input, auth }) => {
    const found = await auth.supabase
      .from('menu_categories')
      .select('id')
      .eq('id', input.categoryId)
      .eq('restaurant_id', input.restaurantId)
      .maybeSingle();
    if (found.error) throw new Error(`Lecture de la catégorie impossible (code ${found.error.code})`);
    if (!found.data) throw new NotFoundError('Catégorie introuvable');

    const { data, error } = await auth.supabase
      .from('menu_categories')
      .update({ start_time: input.startTime, end_time: input.endTime, is_active: input.isActive })
      .eq('id', input.categoryId)
      .eq('restaurant_id', input.restaurantId)
      .select('id');
    // 23514 : une règle de la base (horaires égaux, catégorie active sans horaires) : un code, jamais le détail.
    if (error?.code === '23514') throw new ValidationError({ endTime: ['invalid_hours'] });
    if (error) throw new Error(`Modification de la catégorie impossible (code ${error.code})`);
    // Aucune ligne modifiée : la RLS refuse (restaurant suspendu ou archivé, compte suspendu).
    if (data.length === 0) throw new ForbiddenError('Catégorie non modifiable');
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { categoryId: input.categoryId };
  },
});
