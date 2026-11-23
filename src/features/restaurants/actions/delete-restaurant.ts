'use server';

import { ForbiddenError, NotFoundError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { deleteRestaurantSchema } from '../schemas/restaurant';
import { purgeRestaurant } from '../services/restaurant-status';

/**
 * Suppression DÉFINITIVE d'un restaurant : réservée au SUPERADMINISTRATEUR (rôle exact : « admin » ne suffit pas, un restaurateur
 * non plus), après confirmation explicite, et limitée aux restaurants déjà archivés. Refusée si des paiements ou une
 * sponsorisation y sont rattachés (l'historique financier ne disparaît jamais). Consignée dans `audit_logs`, y compris les refus.
 */
export const deleteRestaurantAction = safeAction({
  name: 'restaurant.delete',
  access: { kind: 'role', role: 'superadmin' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: deleteRestaurantSchema,
  handler: async ({ input }) => {
    const result = await purgeRestaurant(input.restaurantId);
    if (result === 'not_found') throw new NotFoundError('Restaurant introuvable');
    if (result !== 'deleted') throw new ForbiddenError(`Suppression refusée (${result})`);
    return { restaurantId: input.restaurantId };
  },
  audit: {
    action: 'restaurant.delete',
    resourceType: 'restaurant',
    resourceId: (input) => input?.restaurantId,
  },
});
