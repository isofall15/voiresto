'use server';

import { serverPhotoRegistry } from '@/features/restaurant-photos/services/photo-registry';
import { revalidateRestaurantPagesById } from '@/lib/cache/restaurant-pages';
import { ForbiddenError, NotFoundError, ValidationError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { getHmacKey } from '@/lib/security/services';
import { menuTargetSchema, prepareMenuPhotoSchema, registerMenuPhotoSchema } from '../schemas/menu';
import {
  MENU_PHOTOS_BUCKET,
  buildMenuPhotoPath,
  decodeMenuSlot,
  encodeMenuSlot,
  registerMenuPhoto,
  removeMenuPhoto,
} from '../services/menu-photo';

/**
 * Photo d'un menu, en deux temps comme celles d'un restaurant (docs/security.md, section 23.2 et 24).
 *
 * PRÉPARATION : identité, propriété du restaurant, le menu appartient à ce restaurant ; le serveur GÉNÈRE les noms (photo et
 * miniature) et obtient du stockage, avec l'identité de l'utilisateur (RLS du stockage), une adresse d'envoi par fichier, plus un
 * emplacement signé lié au restaurant et au menu. Limitation de débit des envois (vingt par heure).
 */
export const prepareMenuPhotoUploadAction = safeAction({
  name: 'menu-photo.prepare',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.upload,
  schema: prepareMenuPhotoSchema,
  handler: async ({ input, auth }) => {
    const menu = await auth.supabase
      .from('restaurant_menus')
      .select('id')
      .eq('id', input.menuId)
      .eq('restaurant_id', input.restaurantId)
      .maybeSingle();
    if (menu.error) throw new Error(`Lecture du menu impossible (code ${menu.error.code})`);
    if (!menu.data) throw new NotFoundError('Menu introuvable');

    const mainPath = buildMenuPhotoPath(input.restaurantId, input.format);
    const thumbnailPath = buildMenuPhotoPath(input.restaurantId, input.format);
    const bucket = auth.supabase.storage.from(MENU_PHOTOS_BUCKET);
    const [main, thumbnail] = await Promise.all([
      bucket.createSignedUploadUrl(mainPath),
      bucket.createSignedUploadUrl(thumbnailPath),
    ]);
    // Le stockage refuse (restaurant suspendu ou archivé, compte suspendu) : « interdit », jamais le détail.
    if (main.error || thumbnail.error) throw new ForbiddenError('Envoi de photo refusé par le stockage');

    return {
      slot: encodeMenuSlot(
        { restaurantId: input.restaurantId, menuId: input.menuId, mainPath, thumbnailPath },
        getHmacKey(),
        Date.now(),
      ),
      main: { path: mainPath, token: main.data.token },
      thumbnail: { path: thumbnailPath, token: thumbnail.data.token },
    };
  },
});

/**
 * ENREGISTREMENT : l'emplacement signé prouve que les chemins viennent du serveur et ne vaut que pour ce menu. Le serveur relit les
 * deux fichiers (images carrées, signature binaire, taille, dimensions), SUPPRIME tout fichier invalide, puis pose la photo sur le menu.
 */
export const registerMenuPhotoAction = safeAction({
  name: 'menu-photo.register',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: registerMenuPhotoSchema,
  handler: async ({ input, auth }) => {
    const slot = decodeMenuSlot(input.slot, getHmacKey(), Date.now());
    if (!slot || slot.restaurantId !== input.restaurantId || slot.menuId !== input.menuId) {
      throw new ValidationError({ slot: ['invalid_slot'] });
    }
    const result = await registerMenuPhoto(
      auth.supabase,
      {
        actorId: auth.userId,
        restaurantId: input.restaurantId,
        menuId: input.menuId,
        mainPath: slot.mainPath,
        thumbnailPath: slot.thumbnailPath,
      },
      serverPhotoRegistry,
    );
    if (!result.ok) throw new ValidationError({ file: [result.code] });
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { menuId: input.menuId };
  },
});

/** Retrait de la photo d'un menu (les deux fichiers sont supprimés du stockage). */
export const removeMenuPhotoAction = safeAction({
  name: 'menu-photo.remove',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: menuTargetSchema,
  handler: async ({ input, auth }) => {
    await removeMenuPhoto(auth.supabase, input.restaurantId, input.menuId, auth.userId, serverPhotoRegistry);
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { menuId: input.menuId };
  },
});
