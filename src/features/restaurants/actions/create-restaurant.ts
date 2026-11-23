'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import { createRestaurantSchema } from '../schemas/restaurant';
import { insertRestaurant } from '../services/insert-restaurant';
import { resolveRestaurantLocation } from '../services/location';
import { toRestaurantColumns } from '../services/restaurant-columns';
import { discardDraftRestaurant, markPendingPayment } from '../services/restaurant-status';

/**
 * Création d'un restaurant (prompt 14). Un restaurateur peut en créer autant qu'il le souhaite (cahier, partie 4.2) ; chacun a sa
 * fiche et son abonnement.
 *
 *  - TOUT est revalidé ici : le schéma strict (champs obligatoires, indicatif, numéro, coordonnées), puis la chaîne géographique
 *    avec l'état courant de la base. Le navigateur n'est jamais cru ;
 *  - le propriétaire est l'identité de la session : le schéma n'accepte aucun identifiant de propriétaire, de statut ni de
 *    visibilité ; l'identifiant d'URL est généré par le serveur ;
 *  - la fiche est écrite avec le client de l'utilisateur (RLS) en statut « brouillon », non visible ; la base crée son
 *    abonnement « en attente ». Le serveur la passe ensuite en « attente de paiement » (fiche complète). Si ce passage échoue,
 *    le brouillon est supprimé : aucune fiche à moitié créée ne reste, une nouvelle tentative ne crée pas de doublon ;
 *  - jamais visible publiquement avant le paiement : visible = restaurant actif ET abonnement actif (docs/database.md, 0.4).
 *
 * Le brouillon de l'assistant (si l'on en avait un) est effacé : il a servi.
 */
export const createRestaurantAction = safeAction({
  name: 'restaurant.create',
  access: { kind: 'role', role: 'restaurateur' },
  rateLimit: RATE_LIMIT_RULES.write,
  schema: createRestaurantSchema,
  handler: async ({ input, auth }) => {
    const location = await resolveRestaurantLocation(input);
    const restaurantId = await insertRestaurant(
      auth.supabase,
      auth.userId,
      toRestaurantColumns(input, location.slots),
      location.timezone,
    );

    if (!(await markPendingPayment(restaurantId))) {
      await discardDraftRestaurant(restaurantId);
      throw new Error('Passage du restaurant en attente de paiement impossible');
    }

    // Le brouillon n'a plus d'objet ; un échec ici ne doit pas annuler la création (il est repris ou effacé plus tard).
    await auth.supabase.from('restaurant_drafts').delete().eq('owner_id', auth.userId);

    return { restaurantId, warnings: location.warnings };
  },
  audit: {
    action: 'restaurant.create',
    resourceType: 'restaurant',
    resourceId: (_input, result) => result?.restaurantId,
  },
});
