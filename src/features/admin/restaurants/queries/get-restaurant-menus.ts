import 'server-only';
import { z } from 'zod';
import { MENU_PHOTOS_BUCKET } from '@/features/menus/services/menu-photo';
import { MEAL_SERVICES } from '@/features/menus/types/menu';
import { signStoragePaths } from '@/features/restaurant-photos/queries/photo-views';
import type { DbClient } from '@/lib/security/identity';
import type { AdminMenuCategory, AdminRestaurantMenus } from '../types/restaurant';

/**
 * Services et menus d'un restaurant pour l'administration, avec le client de l'administrateur (RLS : « menus:read_all » ou
 * « menus:moderate »). Le nom du restaurant n'est connu que de qui peut lire les fiches. Nul si l'identifiant est mal formé.
 */
export async function getRestaurantMenus(
  supabase: DbClient,
  restaurantId: string,
): Promise<AdminRestaurantMenus | null> {
  if (!z.uuid().safeParse(restaurantId).success) return null;

  const [restaurant, categories, menus] = await Promise.all([
    supabase.from('restaurants').select('name').eq('id', restaurantId).maybeSingle(),
    supabase.from('menu_categories').select('id, kind, is_active, blocked_at').eq('restaurant_id', restaurantId),
    supabase
      .from('restaurant_menus')
      .select('id, category_id, name, description, is_active, blocked_at, photo_path, thumbnail_path, position')
      .eq('restaurant_id', restaurantId)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);
  if (restaurant.error || categories.error || menus.error) {
    throw new Error('Menus du restaurant illisibles');
  }

  const urls = await signStoragePaths(
    supabase,
    MENU_PHOTOS_BUCKET,
    menus.data.flatMap((menu) => (menu.photo_path ? [menu.thumbnail_path ?? menu.photo_path] : [])),
  );

  const ordered = [...categories.data].sort(
    (a, b) => MEAL_SERVICES.indexOf(a.kind) - MEAL_SERVICES.indexOf(b.kind),
  );
  return {
    restaurantName: restaurant.data?.name ?? null,
    categories: ordered.map(
      (category): AdminMenuCategory => ({
        id: category.id,
        kind: category.kind,
        active: category.is_active,
        blocked: category.blocked_at !== null,
        menus: menus.data
          .filter((menu) => menu.category_id === category.id)
          .map((menu) => ({
            id: menu.id,
            name: menu.name,
            description: menu.description,
            active: menu.is_active,
            blocked: menu.blocked_at !== null,
            photo: menu.photo_path ? (urls.get(menu.thumbnail_path ?? menu.photo_path) ?? null) : null,
          })),
      }),
    ),
  };
}
