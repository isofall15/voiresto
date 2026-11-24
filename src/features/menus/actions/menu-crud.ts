'use server';

import { revalidateRestaurantPagesById } from '@/lib/cache/restaurant-pages';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/security/errors';
import type { DbClient } from '@/lib/security/identity';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import {
  createMenuSchema,
  menuTargetSchema,
  reorderMenusSchema,
  setMenuActiveSchema,
  updateMenuSchema,
} from '../schemas/menu';
import { MENU_PHOTOS_BUCKET } from '../services/menu-photo';
import { MAX_MENUS_PER_CATEGORY } from '../types/menu';

/**
 * Création, modification, activation, ordre et suppression des menus d'un restaurant.
 *
 * Toutes passent par `safeAction` avec la garde de propriété (`owner`) ET la RLS (le client de l'utilisateur écrit, jamais la clé de
 * service). Le restaurant d'un menu ne change jamais (aucun droit sur cette colonne), et la clé étrangère composite de la base garantit
 * qu'un menu n'est jamais rattaché à la catégorie d'un autre restaurant. La limite de QUINZE menus par catégorie est vérifiée ici avec un
 * message clair (`limit_reached`) ET garantie par la base (déclencheur avec verrou : sûre sous des envois simultanés) ; si deux requêtes
 * simultanées passent toutes les deux la vérification, la base refuse la seizième et l'erreur est la même.
 */

const LIMIT_ERROR = { categoryId: ['limit_reached'] };

/** Nombre de menus d'une catégorie du restaurant ; la catégorie doit exister dans CE restaurant (sinon « introuvable »). */
async function countMenus(supabase: DbClient, restaurantId: string, categoryId: string): Promise<number> {
  const category = await supabase
    .from('menu_categories')
    .select('id')
    .eq('id', categoryId)
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (category.error) throw new Error(`Lecture de la catégorie impossible (code ${category.error.code})`);
  if (!category.data) throw new NotFoundError('Catégorie introuvable');

  const { count, error } = await supabase
    .from('restaurant_menus')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', categoryId)
    .eq('restaurant_id', restaurantId);
  if (error) throw new Error(`Lecture des menus impossible (code ${error.code})`);
  return count ?? 0;
}

/** Position suivante : à la fin de la catégorie. */
async function nextPosition(supabase: DbClient, categoryId: string): Promise<number> {
  const { data, error } = await supabase
    .from('restaurant_menus')
    .select('position')
    .eq('category_id', categoryId)
    .order('position', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Lecture des positions impossible (code ${error.code})`);
  return data ? data.position + 1 : 0;
}

export const createMenuAction = safeAction({
  name: 'menu.create',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: createMenuSchema,
  handler: async ({ input, auth }) => {
    if ((await countMenus(auth.supabase, input.restaurantId, input.categoryId)) >= MAX_MENUS_PER_CATEGORY) {
      throw new ValidationError(LIMIT_ERROR);
    }
    const position = await nextPosition(auth.supabase, input.categoryId);

    const { data, error } = await auth.supabase
      .from('restaurant_menus')
      .insert({
        restaurant_id: input.restaurantId,
        category_id: input.categoryId,
        name: input.name,
        description: input.description,
        is_active: input.isActive,
        position,
      })
      .select('id')
      .single();
    // 23514 : limite de quinze atteinte entre la vérification et l'écriture (envois simultanés).
    if (error?.code === '23514') throw new ValidationError(LIMIT_ERROR);
    if (error?.code === '42501') throw new ForbiddenError('Création de menu refusée');
    if (error) throw new Error(`Création du menu impossible (code ${error.code})`);
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { menuId: data.id };
  },
});

export const updateMenuAction = safeAction({
  name: 'menu.update',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: updateMenuSchema,
  handler: async ({ input, auth }) => {
    const current = await auth.supabase
      .from('restaurant_menus')
      .select('category_id')
      .eq('id', input.menuId)
      .eq('restaurant_id', input.restaurantId)
      .maybeSingle();
    if (current.error) throw new Error(`Lecture du menu impossible (code ${current.error.code})`);
    if (!current.data) throw new NotFoundError('Menu introuvable');

    // Un menu qui change de catégorie passe en fin de liste de la nouvelle ; la limite de la nouvelle catégorie s'applique.
    const moved = current.data.category_id !== input.categoryId;
    let position: number | undefined;
    if (moved) {
      if ((await countMenus(auth.supabase, input.restaurantId, input.categoryId)) >= MAX_MENUS_PER_CATEGORY) {
        throw new ValidationError(LIMIT_ERROR);
      }
      position = await nextPosition(auth.supabase, input.categoryId);
    }

    const { data, error } = await auth.supabase
      .from('restaurant_menus')
      .update({
        category_id: input.categoryId,
        name: input.name,
        description: input.description,
        is_active: input.isActive,
        ...(position === undefined ? {} : { position }),
      })
      .eq('id', input.menuId)
      .eq('restaurant_id', input.restaurantId)
      .select('id');
    if (error?.code === '23514') throw new ValidationError(LIMIT_ERROR);
    if (error) throw new Error(`Modification du menu impossible (code ${error.code})`);
    if (data.length === 0) throw new ForbiddenError('Menu non modifiable');
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { menuId: input.menuId };
  },
});

/** Désactivation temporaire (ou réactivation) d'un menu, sans le supprimer. */
export const setMenuActiveAction = safeAction({
  name: 'menu.set-active',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: setMenuActiveSchema,
  handler: async ({ input, auth }) => {
    const { data, error } = await auth.supabase
      .from('restaurant_menus')
      .update({ is_active: input.isActive })
      .eq('id', input.menuId)
      .eq('restaurant_id', input.restaurantId)
      .select('id');
    if (error) throw new Error(`Modification du menu impossible (code ${error.code})`);
    if (data.length === 0) throw new NotFoundError('Menu introuvable');
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { menuId: input.menuId };
  },
});

/** Réordonnancement : le nouvel ordre COMPLET des menus de la catégorie (aucun menu de plus ni de moins). */
export const reorderMenusAction = safeAction({
  name: 'menu.reorder',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: reorderMenusSchema,
  handler: async ({ input, auth }) => {
    const existing = await auth.supabase
      .from('restaurant_menus')
      .select('id')
      .eq('category_id', input.categoryId)
      .eq('restaurant_id', input.restaurantId);
    if (existing.error) throw new Error(`Lecture des menus impossible (code ${existing.error.code})`);

    const known = new Set(existing.data.map((menu) => menu.id));
    if (known.size !== input.menuIds.length || input.menuIds.some((id) => !known.has(id))) {
      throw new ValidationError({ menuIds: ['mismatch'] });
    }
    for (const [position, menuId] of input.menuIds.entries()) {
      const { error } = await auth.supabase
        .from('restaurant_menus')
        .update({ position })
        .eq('id', menuId)
        .eq('restaurant_id', input.restaurantId);
      if (error) throw new Error(`Réordonnancement impossible (code ${error.code})`);
    }
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { count: input.menuIds.length };
  },
});

/** Suppression d'un menu : la ligne, puis les fichiers de sa photo. Consignée dans `audit_logs`. */
export const deleteMenuAction = safeAction({
  name: 'menu.delete',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: menuTargetSchema,
  handler: async ({ input, auth }) => {
    const current = await auth.supabase
      .from('restaurant_menus')
      .select('photo_path, thumbnail_path')
      .eq('id', input.menuId)
      .eq('restaurant_id', input.restaurantId)
      .maybeSingle();
    if (current.error) throw new Error(`Lecture du menu impossible (code ${current.error.code})`);
    if (!current.data) throw new NotFoundError('Menu introuvable');

    const deleted = await auth.supabase
      .from('restaurant_menus')
      .delete()
      .eq('id', input.menuId)
      .eq('restaurant_id', input.restaurantId)
      .select('id');
    if (deleted.error) throw new Error(`Suppression du menu impossible (code ${deleted.error.code})`);
    // Aucune ligne supprimée : la RLS refuse (restaurant suspendu ou archivé).
    if (deleted.data.length === 0) throw new ForbiddenError('Menu non supprimable');

    const files = [current.data.photo_path, current.data.thumbnail_path].filter((path): path is string => path !== null);
    if (files.length > 0) await auth.supabase.storage.from(MENU_PHOTOS_BUCKET).remove(files);
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { menuId: input.menuId };
  },
  audit: { action: 'menu.delete', resourceType: 'menu', resourceId: (input) => input?.menuId },
});
