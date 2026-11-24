import 'server-only';

/**
 * Invalidation des pages publiques d'un restaurant (prompt 17) : façade du dossier des restaurants.
 *
 * L'implémentation vit dans `src/lib/cache/restaurant-pages.ts`, module neutre : les actions des photos et des menus doivent
 * l'appeler aussi, et les fonctionnalités ne dépendent pas les unes des autres en cercle (les restaurants importent déjà les
 * photos). À appeler APRÈS chaque écriture réussie qui peut changer ce que voit le public :
 *  - informations, photos, menus et horaires d'un restaurant : `revalidateRestaurantPages(slug)` ou `...ById(client, id)` ;
 *  - statut ou visibilité (activation, suspension, expiration, archivage, suppression) et abonnement : idem, avec le client
 *    administrateur du traitement (webhook de paiement, tâche planifiée, action d'administration).
 */
export {
  PUBLIC_SLUG_MAX_LENGTH,
  PUBLIC_SLUG_MIN_LENGTH,
  isPublicSlug,
  restaurantPageTag,
  revalidateRestaurantPages,
  revalidateRestaurantPagesById,
} from '@/lib/cache/restaurant-pages';
