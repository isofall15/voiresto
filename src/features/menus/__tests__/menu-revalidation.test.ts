import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecordingClient } from '@/features/restaurant-photos/__tests__/recording-client';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';

// Invalidation des pages publiques (prompt 17) : chaque modification RÉUSSIE d'un menu ou d'un service demande la régénération des
// pages du restaurant (étiquette « restaurant:<identifiant d'URL> ») ; un refus ou une erreur n'invalide rien (rien n'a changé).

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const CATEGORY = '44444444-4444-4444-8444-444444444444';
const MENU = '55555555-5555-4555-8555-555555555555';

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => 'essai-cle-hmac-00000000000000000000000',
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({ requestId: 'req_essai', ip: '41.82.10.5', ipHash: 'b'.repeat(64), origin: null, fetchSite: null }),
}));

let env = createRecordingClient();
const requireUser = vi.fn();
vi.mock('@/lib/security/guards', () => ({ requireUser, requireRole: vi.fn(), requirePermission: vi.fn(), assertRestaurantOwnership: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/security/audit', () => ({ auditLog: vi.fn().mockResolvedValue(true) }));

// F7 : le retrait de la photo d'un menu est écrit par le serveur (fonction de la base réservée à la clé de service), doublé ici.
vi.mock('@/features/restaurant-photos/services/photo-registry', () => ({
  serverPhotoRegistry: { recordRestaurantPhoto: vi.fn(), setMenuPhoto: vi.fn().mockResolvedValue({ ok: true }) },
}));

const revalidateById = vi.fn();
vi.mock('@/lib/cache/restaurant-pages', () => ({ revalidateRestaurantPagesById: revalidateById }));

const { updateMenuCategoryAction } = await import('../actions/menu-category');
const { createMenuAction, updateMenuAction, setMenuActiveAction, reorderMenusAction, deleteMenuAction } = await import('../actions/menu-crud');
const { removeMenuPhotoAction } = await import('../actions/menu-photo');

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  env = createRecordingClient();
  requireUser.mockReset().mockImplementation(async () => ({ userId: USER_ID, roles: ['restaurateur'], supabase: env.client }));
  revalidateById.mockReset().mockResolvedValue(true);
});

const expectRevalidated = () => {
  expect(revalidateById).toHaveBeenCalledTimes(1);
  expect(revalidateById).toHaveBeenCalledWith(env.client, RESTAURANT);
};

describe('menus : les pages publiques sont régénérées après chaque modification réussie', () => {
  it('horaires et activation d’un service', async () => {
    env.outcomes['menu_categories.select'] = [{ data: { id: CATEGORY } }];
    env.outcomes['menu_categories.update'] = [{ data: [{ id: CATEGORY }] }];

    const result = await updateMenuCategoryAction({ restaurantId: RESTAURANT, categoryId: CATEGORY, startTime: '11:00', endTime: '15:00', isActive: true });

    expect(result.ok).toBe(true);
    expectRevalidated();
  });

  it('création, modification, activation, ordre et suppression d’un menu', async () => {
    env.outcomes['menu_categories.select'] = [{ data: { id: CATEGORY } }];
    env.outcomes['restaurant_menus.select'] = [{ data: { category_id: CATEGORY, position: 1, photo_path: null, thumbnail_path: null }, count: 0 }];
    env.outcomes['restaurant_menus.insert'] = [{ data: { id: MENU } }];
    env.outcomes['restaurant_menus.update'] = [{ data: [{ id: MENU }] }];
    env.outcomes['restaurant_menus.delete'] = [{ data: [{ id: MENU }] }];
    const base = { restaurantId: RESTAURANT, categoryId: CATEGORY, name: 'Thiéboudienne', description: 'Riz', isActive: true };

    expect((await createMenuAction(base)).ok).toBe(true);
    expect((await updateMenuAction({ ...base, menuId: MENU })).ok).toBe(true);
    expect((await setMenuActiveAction({ restaurantId: RESTAURANT, menuId: MENU, isActive: false })).ok).toBe(true);
    env.outcomes['restaurant_menus.select'] = [{ data: [{ id: MENU }] }];
    expect((await reorderMenusAction({ restaurantId: RESTAURANT, categoryId: CATEGORY, menuIds: [MENU] })).ok).toBe(true);
    env.outcomes['restaurant_menus.select'] = [{ data: { photo_path: null, thumbnail_path: null } }];
    expect((await deleteMenuAction({ restaurantId: RESTAURANT, menuId: MENU })).ok).toBe(true);

    expect(revalidateById).toHaveBeenCalledTimes(5);
    for (const call of revalidateById.mock.calls) expect(call).toEqual([env.client, RESTAURANT]);
  });

  it('retrait de la photo d’un menu', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: { photo_path: null, thumbnail_path: null } }];

    const result = await removeMenuPhotoAction({ restaurantId: RESTAURANT, menuId: MENU });

    expect(result.ok).toBe(true);
    expectRevalidated();
  });

  it('un refus de la base (restaurant suspendu : aucune ligne modifiée) n’invalide RIEN', async () => {
    env.outcomes['menu_categories.select'] = [{ data: { id: CATEGORY } }];
    env.outcomes['menu_categories.update'] = [{ data: [] }];
    env.outcomes['restaurant_menus.update'] = [{ data: [] }];

    const category = await updateMenuCategoryAction({ restaurantId: RESTAURANT, categoryId: CATEGORY, startTime: '11:00', endTime: '15:00', isActive: true });
    const active = await setMenuActiveAction({ restaurantId: RESTAURANT, menuId: MENU, isActive: false });

    expect(category.ok).toBe(false);
    expect(active.ok).toBe(false);
    expect(revalidateById).not.toHaveBeenCalled();
  });

  it('une entrée invalide est refusée avant toute écriture, donc sans invalidation', async () => {
    const result = await updateMenuCategoryAction({ restaurantId: RESTAURANT, categoryId: CATEGORY, startTime: '25:00', endTime: '15:00', isActive: true });

    expect(result.ok).toBe(false);
    expect(revalidateById).not.toHaveBeenCalled();
  });
});
