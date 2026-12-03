import 'server-only';
import { notFound } from 'next/navigation';
import { signStoragePaths } from '@/features/restaurant-photos/queries/photo-views';
import type { Locale } from '@/i18n/config';
import { NotFoundError } from '@/lib/security/errors';
import { assertRestaurantOwnership } from '@/lib/security/guards';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import { MENU_PHOTOS_BUCKET } from '../services/menu-photo';
import { normalizeDbTime } from '../services/times';
import { MEAL_SERVICES, type CategoryView, type MenuView } from '../types/menu';

export type RestaurantMenus = {
  restaurant: { id: string; name: string; canEdit: boolean };
  categories: CategoryView[];
};

/**
 * Les quatre services de repas d'un restaurant du restaurateur connecté, avec leurs menus dans l'ordre d'affichage. Authentifie
 * l'appelant, puis exige qu'il soit propriétaire (un restaurant inexistant ou d'un autre répond « introuvable », page 404). Lecture
 * avec SON client : la RLS ne lui montre que ses restaurants, ses catégories et ses menus. Les photos sont des miniatures carrées
 * signées (seau privé, adresses d'une heure).
 */
export async function loadRestaurantMenus(locale: Locale, restaurantId: string): Promise<RestaurantMenus> {
  const auth = await requireUserOrRedirect(locale);
  try {
    await assertRestaurantOwnership(auth, restaurantId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const [restaurant, categories, menus] = await Promise.all([
    auth.supabase.from('restaurants').select('id, name, status').eq('id', restaurantId).eq('owner_id', auth.userId).maybeSingle(),
    auth.supabase
      .from('menu_categories')
      .select('id, kind, start_time, end_time, is_active, blocked_at')
      .eq('restaurant_id', restaurantId),
    auth.supabase
      .from('restaurant_menus')
      .select('id, category_id, name, description, is_active, position, photo_path, thumbnail_path, created_at, blocked_at')
      .eq('restaurant_id', restaurantId)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);
  if (restaurant.error) throw new Error(`Lecture du restaurant impossible (code ${restaurant.error.code})`);
  if (!restaurant.data) notFound();
  if (categories.error) throw new Error(`Lecture des catégories impossible (code ${categories.error.code})`);
  if (menus.error) throw new Error(`Lecture des menus impossible (code ${menus.error.code})`);

  const urls = await signStoragePaths(
    auth.supabase,
    MENU_PHOTOS_BUCKET,
    menus.data.flatMap((menu) => (menu.photo_path ? [menu.thumbnail_path ?? menu.photo_path] : [])),
  );

  const byCategory = new Map<string, MenuView[]>();
  for (const menu of menus.data) {
    const signed = menu.photo_path ? urls.get(menu.thumbnail_path ?? menu.photo_path) : undefined;
    const view: MenuView = {
      id: menu.id,
      name: menu.name,
      description: menu.description,
      isActive: menu.is_active,
      position: menu.position,
      categoryId: menu.category_id,
      photo: signed ? { url: signed, alt: menu.name } : null,
      ...(menu.blocked_at ? { blocked: true } : {}),
    };
    byCategory.set(menu.category_id, [...(byCategory.get(menu.category_id) ?? []), view]);
  }

  const ordered = [...categories.data].sort(
    (a, b) => MEAL_SERVICES.indexOf(a.kind) - MEAL_SERVICES.indexOf(b.kind),
  );
  return {
    restaurant: {
      id: restaurant.data.id,
      name: restaurant.data.name,
      // Un restaurant suspendu ou archivé n'est plus modifiable par son propriétaire (la base le refuse aussi).
      canEdit: restaurant.data.status !== 'suspended' && restaurant.data.status !== 'archived',
    },
    categories: ordered.map((category) => ({
      id: category.id,
      kind: category.kind,
      startTime: normalizeDbTime(category.start_time),
      endTime: normalizeDbTime(category.end_time),
      isActive: category.is_active,
      menus: byCategory.get(category.id) ?? [],
      ...(category.blocked_at ? { blocked: true } : {}),
    })),
  };
}

/** Un menu à modifier : ses valeurs, sa photo, et les catégories du restaurant (avec leur nombre de menus) pour le choix de la catégorie. */
export async function loadMenuForEdit(
  locale: Locale,
  restaurantId: string,
  menuId: string,
): Promise<{ restaurant: RestaurantMenus['restaurant']; categories: CategoryView[]; menu: MenuView }> {
  const { restaurant, categories } = await loadRestaurantMenus(locale, restaurantId);
  const menu = categories.flatMap((category) => category.menus).find((item) => item.id === menuId);
  if (!menu) notFound();
  return { restaurant, categories, menu };
}
