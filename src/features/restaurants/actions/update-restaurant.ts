'use server';

import { ForbiddenError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { updateRestaurantSchema } from '../schemas/restaurant';
import { resolveRestaurantLocation } from '../services/location';
import { toRestaurantColumns } from '../services/restaurant-columns';
import { revalidateRestaurantPages } from '../services/revalidate-public';
import { markPendingPayment } from '../services/restaurant-status';

/**
 * Modification d'un restaurant : mêmes champs et mêmes validations que la création.
 *
 * La propriété est vérifiée DEUX fois : par la garde (`access.kind === 'owner'`, qui répond « introuvable » pour le restaurant
 * d'un autre comme pour un restaurant inexistant) puis par la base (la RLS ne laisse modifier que le restaurant de l'identité
 * authentifiée, ni suspendu ni archivé). Le schéma strict refuse tout champ inconnu : un champ `status`, `isPubliclyVisible` ou
 * `ownerId` envoyé par le navigateur est REFUSÉ et n'est jamais appliqué ; la base le refuserait aussi (privilèges de colonnes
 * et déclencheurs). L'identifiant d'URL ne change pas (les liens partagés restent valables).
 *
 * Un restaurant encore « brouillon » (création interrompue) passe en « attente de paiement » dès que sa fiche est complète.
 * Le texte alternatif des photos suit le nom du restaurant.
 */
export const updateRestaurantAction = safeAction({
  name: 'restaurant.update',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: updateRestaurantSchema,
  handler: async ({ input, auth }) => {
    const location = await resolveRestaurantLocation(input);

    const { data, error } = await auth.supabase
      .from('restaurants')
      .update(toRestaurantColumns(input, location.slots))
      .eq('id', input.restaurantId)
      .select('id, status, slug')
      .maybeSingle();
    if (error) throw new Error(`Modification du restaurant impossible (code ${error.code})`);
    // Aucune ligne modifiée : la RLS refuse (restaurant suspendu ou archivé, compte suspendu).
    if (!data) throw new ForbiddenError('Restaurant non modifiable');

    if (data.status === 'draft' && !(await markPendingPayment(data.id))) {
      throw new Error('Passage du restaurant en attente de paiement impossible');
    }

    // Texte alternatif des photos : généré à partir du nom du restaurant.
    const photos = await auth.supabase
      .from('restaurant_photos')
      .update({ alt_text: input.name })
      .eq('restaurant_id', data.id);
    if (photos.error) throw new Error(`Mise à jour du texte alternatif impossible (code ${photos.error.code})`);

    // Les pages publiques (restaurant et menus) sont régénérées à la prochaine visite.
    revalidateRestaurantPages(data.slug);

    return { restaurantId: data.id, warnings: location.warnings };
  },
  audit: {
    action: 'restaurant.update',
    resourceType: 'restaurant',
    resourceId: (input) => input?.restaurantId,
  },
});
