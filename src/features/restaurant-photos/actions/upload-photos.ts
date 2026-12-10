'use server';

import { revalidateRestaurantPagesById } from '@/lib/cache/restaurant-pages';
import { getPublicSettings } from '@/lib/platform/public-settings';
import { ForbiddenError, ValidationError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { getHmacKey } from '@/lib/security/services';
import { prepareUploadSchema, registerPhotoSchema } from '../schemas/photos';
import { serverPhotoRegistry } from '../services/photo-registry';
import { buildPhotoPath, decodePhotoSlot, encodePhotoSlot } from '../services/photo-slot';
import { RESTAURANT_PHOTOS_BUCKET, registerPhoto } from '../services/register-photo';

/**
 * Étape 1 de l'envoi des photos : PRÉPARATION. Le serveur vérifie l'identité, la propriété du restaurant (garde `owner`), la
 * limite de photos de la plateforme (huit au plus), puis GÉNÈRE lui-même les noms des fichiers (photo et miniature : `{restaurant}/{uuid}.{extension}`) et
 * obtient du stockage, avec l'identité de l'utilisateur (la RLS du stockage s'applique : seul le propriétaire d'un restaurant
 * modifiable obtient une autorisation), une adresse d'envoi à usage unique par fichier. Le navigateur envoie ensuite ses
 * fichiers DIRECTEMENT au stockage (aucun fichier ne transite par le serveur de l'application), puis appelle l'enregistrement.
 *
 * Limitation de débit propre aux envois : vingt préparations par heure. Chacune peut préparer jusqu'à huit images.
 */
export const prepareRestaurantPhotoUploadAction = safeAction({
  name: 'restaurant-photo.prepare',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.upload,
  schema: prepareUploadSchema,
  handler: async ({ input, auth }) => {
    const existing = await auth.supabase
      .from('restaurant_photos')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', input.restaurantId);
    if (existing.error) throw new Error(`Lecture des photos impossible (code ${existing.error.code})`);
    // Limite réglée par la plateforme (huit au plus) ; la base la fait respecter à l'enregistrement.
    const { maxPhotos } = await getPublicSettings();
    if ((existing.count ?? 0) + input.files.length > maxPhotos) {
      throw new ValidationError({ files: ['limit_reached'] });
    }

    const bucket = auth.supabase.storage.from(RESTAURANT_PHOTOS_BUCKET);
    const slots = [];
    for (const file of input.files) {
      const mainPath = buildPhotoPath(input.restaurantId, file.format);
      const thumbnailPath = buildPhotoPath(input.restaurantId, file.format);
      const [main, thumbnail] = await Promise.all([
        bucket.createSignedUploadUrl(mainPath),
        bucket.createSignedUploadUrl(thumbnailPath),
      ]);
      // Le stockage refuse (restaurant suspendu ou archivé, compte suspendu) : « interdit », jamais le détail.
      if (main.error || thumbnail.error) throw new ForbiddenError('Envoi de photo refusé par le stockage');

      slots.push({
        slot: encodePhotoSlot(
          { restaurantId: input.restaurantId, mainPath, thumbnailPath },
          getHmacKey(),
          Date.now(),
        ),
        main: { path: mainPath, token: main.data.token },
        thumbnail: { path: thumbnailPath, token: thumbnail.data.token },
      });
    }
    return { slots };
  },
});

/**
 * Étape 2 : ENREGISTREMENT. L'emplacement rendu à la préparation est signé : il prouve que les chemins viennent du serveur et
 * ne vaut que pour ce restaurant et un délai limité. Le serveur relit les fichiers (signature binaire, taille, dimensions), SUPPRIME
 * tout fichier invalide, puis enregistre la photo par le serveur (fonction de la base réservée à la clé de service, après la garde de propriété ; le
 * propriétaire n'écrit plus lui-même la ligne d'une photo). Le texte alternatif est généré à partir
 * du nom du restaurant. La première photo devient la photo principale.
 */
export const registerRestaurantPhotoAction = safeAction({
  name: 'restaurant-photo.register',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: registerPhotoSchema,
  handler: async ({ input, auth }) => {
    const slot = decodePhotoSlot(input.slot, getHmacKey(), Date.now());
    if (!slot || slot.restaurantId !== input.restaurantId) {
      throw new ValidationError({ slot: ['invalid_slot'] });
    }

    const restaurant = await auth.supabase
      .from('restaurants')
      .select('name')
      .eq('id', input.restaurantId)
      .maybeSingle();
    if (restaurant.error || !restaurant.data) throw new Error('Lecture du restaurant impossible');

    const result = await registerPhoto(
      auth.supabase,
      {
        actorId: auth.userId,
        restaurantId: input.restaurantId,
        mainPath: slot.mainPath,
        thumbnailPath: slot.thumbnailPath,
        altText: restaurant.data.name,
      },
      serverPhotoRegistry,
    );
    if (!result.ok) throw new ValidationError({ file: [result.code] });
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { photoId: result.photoId };
  },
});
