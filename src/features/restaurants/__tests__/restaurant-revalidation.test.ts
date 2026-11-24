import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecordingClient } from '@/features/restaurant-photos/__tests__/recording-client';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';

// Invalidation des pages publiques (prompt 17) : la modification et l'archivage d'un restaurant, et les actions sur ses photos,
// demandent la régénération de ses pages publiques APRÈS l'écriture réussie ; un refus n'invalide rien.

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const PHOTO = '55555555-5555-4555-8555-555555555555';
const SLUG = 'chez-awa-k3j9x2';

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

const revalidate = vi.fn();
const revalidateById = vi.fn();
vi.mock('@/lib/cache/restaurant-pages', () => ({ revalidateRestaurantPages: revalidate, revalidateRestaurantPagesById: revalidateById }));

vi.mock('../services/location', () => ({ resolveRestaurantLocation: vi.fn().mockResolvedValue({ slots: {}, timezone: 'Africa/Dakar', warnings: [] }) }));
const markPendingPayment = vi.fn();
const archiveOwnedRestaurant = vi.fn();
vi.mock('../services/restaurant-status', () => ({ markPendingPayment, archiveOwnedRestaurant, discardDraftRestaurant: vi.fn(), purgeRestaurant: vi.fn() }));

const { updateRestaurantAction } = await import('../actions/update-restaurant');
const { archiveRestaurantAction } = await import('../actions/archive-restaurant');
const { setPrimaryRestaurantPhotoAction, reorderRestaurantPhotosAction, deleteRestaurantPhotoAction } = await import('@/features/restaurant-photos/actions/manage-photos');

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  env = createRecordingClient();
  requireUser.mockReset().mockImplementation(async () => ({ userId: USER_ID, roles: ['restaurateur'], supabase: env.client }));
  revalidate.mockReset().mockReturnValue(true);
  revalidateById.mockReset().mockResolvedValue(true);
  markPendingPayment.mockReset().mockResolvedValue(true);
  archiveOwnedRestaurant.mockReset().mockResolvedValue(true);
});

const update = {
  restaurantId: RESTAURANT,
  name: 'Chez Awa',
  description: 'Cuisine maison',
  countryId: '11111111-1111-4111-8111-111111111111',
  unitIds: ['22222222-2222-4222-8222-222222222222'],
  manualLocality: '',
  neighborhood: 'Plateau',
  phoneCountryCode: '221',
  phoneNumber: '771234567',
  latitude: 14.6937,
  longitude: -17.4441,
};

describe('restaurant : les pages publiques sont régénérées après une écriture réussie', () => {
  it('modification : invalide les pages de CE restaurant (identifiant d’URL lu avec la ligne modifiée)', async () => {
    env.outcomes['restaurants.update'] = [{ data: { id: RESTAURANT, status: 'active', slug: SLUG } }];
    env.outcomes['restaurant_photos.update'] = [{ data: [] }];

    const result = await updateRestaurantAction(update);

    expect(result.ok).toBe(true);
    expect(revalidate).toHaveBeenCalledTimes(1);
    expect(revalidate).toHaveBeenCalledWith(SLUG);
  });

  it('modification refusée par la base (aucune ligne) : aucune invalidation', async () => {
    env.outcomes['restaurants.update'] = [{ data: null }];

    const result = await updateRestaurantAction(update);

    expect(result.ok).toBe(false);
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('archivage : invalide les pages (le restaurant devient « introuvable » à la visite suivante)', async () => {
    const result = await archiveRestaurantAction({ restaurantId: RESTAURANT, confirm: true });

    expect(result.ok).toBe(true);
    expect(revalidateById).toHaveBeenCalledTimes(1);
    expect(revalidateById).toHaveBeenCalledWith(env.client, RESTAURANT);
  });

  it('archivage refusé (suspendu, déjà archivé) ou non confirmé : aucune invalidation', async () => {
    archiveOwnedRestaurant.mockResolvedValue(false);
    expect((await archiveRestaurantAction({ restaurantId: RESTAURANT, confirm: true })).ok).toBe(false);
    expect((await archiveRestaurantAction({ restaurantId: RESTAURANT, confirm: false } as never)).ok).toBe(false);

    expect(revalidateById).not.toHaveBeenCalled();
  });

  it('photos : photo principale, ordre et suppression invalident les pages', async () => {
    env.outcomes['restaurant_photos.select'] = [{ data: { id: PHOTO, storage_path: 'a/b.webp', thumbnail_path: null, is_primary: false } }];
    env.outcomes['restaurant_photos.update'] = [{ data: [] }];
    env.outcomes['restaurant_photos.delete'] = [{ data: [{ id: PHOTO }] }];

    expect((await setPrimaryRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO })).ok).toBe(true);
    env.outcomes['restaurant_photos.select'] = [{ data: [{ id: PHOTO }] }];
    expect((await reorderRestaurantPhotosAction({ restaurantId: RESTAURANT, photoIds: [PHOTO] })).ok).toBe(true);
    env.outcomes['restaurant_photos.select'] = [{ data: { id: PHOTO, storage_path: 'a/b.webp', thumbnail_path: null, is_primary: false } }];
    expect((await deleteRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO })).ok).toBe(true);

    expect(revalidateById).toHaveBeenCalledTimes(3);
    for (const call of revalidateById.mock.calls) expect(call).toEqual([env.client, RESTAURANT]);
  });

  it('photo introuvable : aucune invalidation', async () => {
    env.outcomes['restaurant_photos.select'] = [{ data: null }];

    expect((await setPrimaryRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO })).ok).toBe(false);
    expect(revalidateById).not.toHaveBeenCalled();
  });
});
