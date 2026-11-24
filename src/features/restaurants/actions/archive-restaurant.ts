'use server';

import { ForbiddenError } from '@/lib/security/errors';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { archiveRestaurantSchema } from '../schemas/restaurant';
import { revalidateRestaurantPagesById } from '../services/revalidate-public';
import { archiveOwnedRestaurant } from '../services/restaurant-status';

/**
 * Archivage (suppression logique) d'un restaurant par son propriétaire, APRÈS CONFIRMATION EXPLICITE : le champ `confirm` est
 * obligatoire et doit valoir vrai (schéma strict). La propriété est vérifiée par la garde (`access.kind === 'owner'`).
 *
 * Le restaurant n'est jamais effacé : son statut devient « archivé » (la base pose la date d'archivage et retire la visibilité
 * publique). Un restaurant suspendu par la modération ne s'archive pas (seul un administrateur lève la suspension), ni un
 * restaurant déjà archivé : la réponse est alors « interdit ». La suppression DÉFINITIVE est réservée au superadministrateur
 * (`deleteRestaurantAction`). L'archivage est consigné dans `audit_logs`.
 */
export const archiveRestaurantAction = safeAction({
  name: 'restaurant.archive',
  access: { kind: 'owner', restaurantId: (input) => input.restaurantId },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: archiveRestaurantSchema,
  handler: async ({ input, auth }) => {
    if (!(await archiveOwnedRestaurant(input.restaurantId))) {
      throw new ForbiddenError('Restaurant non archivable (suspendu ou déjà archivé)');
    }
    // Un restaurant archivé n'est plus public : ses pages renvoient « introuvable » dès la prochaine visite.
    await revalidateRestaurantPagesById(auth.supabase, input.restaurantId);
    return { restaurantId: input.restaurantId };
  },
  audit: {
    action: 'restaurant.archive',
    resourceType: 'restaurant',
    resourceId: (input) => input?.restaurantId,
  },
});
