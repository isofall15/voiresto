import 'server-only';
import { revalidateRestaurantPagesById } from '@/lib/cache/restaurant-pages';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Régénère les pages publiques d'un restaurant après une action d'administration, APRÈS que la base l'a autorisée et
 * appliquée. L'identifiant d'adresse est lu avec la clé de service : un administrateur des menus ou des abonnements n'a pas
 * forcément le droit de lire la fiche. Jamais d'erreur propagée.
 */
export async function revalidateAfterAdminChange(restaurantId: unknown): Promise<void> {
  if (typeof restaurantId !== 'string') return;
  await revalidateRestaurantPagesById(createAdminClient(), restaurantId);
}
