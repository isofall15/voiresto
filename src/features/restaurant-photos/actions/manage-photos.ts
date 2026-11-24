'use server';

import { revalidateRestaurantPagesById } from '@/lib/cache/restaurant-pages';
import { NotFoundError, ValidationError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { photoTargetSchema, reorderPhotosSchema } from '../schemas/photos';
import { RESTAURANT_PHOTOS_BUCKET } from '../services/register-photo';

/**
 * Photo principale : une seule par restaurant (index unique de la base). Le serveur vérifie que la photo appartient bien au
 * restaurant (garde `owner`, puis lecture sous RLS), retire l'ancienne principale puis désigne la nouvelle.
 */
export const setPrimaryRestaurantPhotoAction = safeAction({
  name: 'restaurant-photo.set-primary',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: photoTargetSchema,
  handler: async ({ input, auth }) => {
    const target = await auth.supabase
      .from('restaurant_photos')
      .select('id')
      .eq('id', input.photoId)
      .eq('restaurant_id', input.restaurantId)
      .maybeSingle();
    if (target.error) throw new Error(`Lecture de la photo impossible (code ${target.error.code})`);
    if (!target.data) throw new NotFoundError('Photo introuvable');

    const cleared = await auth.supabase
      .from('restaurant_photos')
      .update({ is_primary: false })
      .eq('restaurant_id', input.restaurantId)
      .eq('is_primary', true);
    if (cleared.error) throw new Error(`Changement de photo principale impossible (code ${cleared.error.code})`);

    const set = await auth.supabase
      .from('restaurant_photos')
      .update({ is_primary: true })
      .eq('id', input.photoId)
      .eq('restaurant_id', input.restaurantId);
    if (set.error) throw new Error(`Changement de photo principale impossible (code ${set.error.code})`);
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { photoId: input.photoId };
  },
});

/**
 * Réordonnancement : le navigateur envoie le nouvel ordre COMPLET (les identifiants des photos du restaurant). Le serveur
 * vérifie que ce sont exactement les photos du restaurant (aucune de plus, aucune de moins), puis numérote les positions.
 */
export const reorderRestaurantPhotosAction = safeAction({
  name: 'restaurant-photo.reorder',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: reorderPhotosSchema,
  handler: async ({ input, auth }) => {
    const existing = await auth.supabase
      .from('restaurant_photos')
      .select('id')
      .eq('restaurant_id', input.restaurantId);
    if (existing.error) throw new Error(`Lecture des photos impossible (code ${existing.error.code})`);

    const known = new Set(existing.data.map((photo) => photo.id));
    if (known.size !== input.photoIds.length || input.photoIds.some((id) => !known.has(id))) {
      throw new ValidationError({ photoIds: ['mismatch'] });
    }

    for (const [position, photoId] of input.photoIds.entries()) {
      const { error } = await auth.supabase
        .from('restaurant_photos')
        .update({ position })
        .eq('id', photoId)
        .eq('restaurant_id', input.restaurantId);
      if (error) throw new Error(`Réordonnancement impossible (code ${error.code})`);
    }
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { count: input.photoIds.length };
  },
});

/**
 * Suppression d'une photo : la ligne, puis ses deux fichiers du stockage (sous la RLS du stockage). Si c'était la photo
 * principale, la première photo restante le devient. Consignée dans `audit_logs`.
 */
export const deleteRestaurantPhotoAction = safeAction({
  name: 'restaurant-photo.delete',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: photoTargetSchema,
  handler: async ({ input, auth }) => {
    const photo = await auth.supabase
      .from('restaurant_photos')
      .select('storage_path, thumbnail_path, is_primary')
      .eq('id', input.photoId)
      .eq('restaurant_id', input.restaurantId)
      .maybeSingle();
    if (photo.error) throw new Error(`Lecture de la photo impossible (code ${photo.error.code})`);
    if (!photo.data) throw new NotFoundError('Photo introuvable');

    const deleted = await auth.supabase
      .from('restaurant_photos')
      .delete()
      .eq('id', input.photoId)
      .eq('restaurant_id', input.restaurantId)
      .select('id');
    if (deleted.error) throw new Error(`Suppression de la photo impossible (code ${deleted.error.code})`);
    if (deleted.data.length === 0) throw new NotFoundError('Photo introuvable');

    const paths = photo.data.thumbnail_path
      ? [photo.data.storage_path, photo.data.thumbnail_path]
      : [photo.data.storage_path];
    await auth.supabase.storage.from(RESTAURANT_PHOTOS_BUCKET).remove(paths);

    if (photo.data.is_primary) {
      const next = await auth.supabase
        .from('restaurant_photos')
        .select('id')
        .eq('restaurant_id', input.restaurantId)
        .order('position', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (next.data) {
        await auth.supabase.from('restaurant_photos').update({ is_primary: true }).eq('id', next.data.id);
      }
    }
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { photoId: input.photoId };
  },
  audit: {
    action: 'restaurant_photo.delete',
    resourceType: 'restaurant_photo',
    resourceId: (input) => input?.photoId,
  },
});
