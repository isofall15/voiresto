import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { logger } from '@/lib/security/logger';
import { OWNER_ARCHIVABLE_STATUSES } from './status';

/**
 * Transitions de statut d'un restaurant faites PAR LE SERVEUR. La base refuse à un client (donc au propriétaire) tout
 * changement de statut : « brouillon » vers « en attente de paiement » et l'archivage sont des opérations du serveur
 * (docs/roles-permissions.md, section 5.2). Elles passent par le client administrateur, SEULEMENT après que l'action a vérifié
 * l'identité, le rôle et la propriété du restaurant (`safeAction` avec `access.kind === 'owner'`) ; chacune ne suit qu'UNE
 * transition précise, avec le statut de départ attendu dans la requête (aucune autre transition n'est possible ici).
 *
 * C'est la seule exception documentée à la règle « la clé de service n'est jamais utilisée pour l'opération d'un utilisateur
 * ordinaire » (docs/security.md, section 3, règle 6).
 */

/** Brouillon → en attente de paiement (fiche complète). Vrai si la transition a eu lieu. */
export async function markPendingPayment(restaurantId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('restaurants')
    .update({ status: 'pending_payment' })
    .eq('id', restaurantId)
    .eq('status', 'draft')
    .select('id');
  if (error) {
    // Code SQLSTATE seulement : le message de la base peut citer des valeurs de la fiche.
    logger.error('restaurant_status_failed', { transition: 'pending_payment', sqlState: error.code });
    return false;
  }
  return data.length === 1;
}

/** Archivage par le propriétaire (suppression logique) : tout statut sauf « suspendu » et « archivé ». Vrai si archivé. */
export async function archiveOwnedRestaurant(restaurantId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('restaurants')
    .update({ status: 'archived' })
    .eq('id', restaurantId)
    .in('status', [...OWNER_ARCHIVABLE_STATUSES])
    .select('id');
  if (error) throw new Error(`Archivage impossible (code ${error.code})`);
  return data.length === 1;
}

/**
 * Compensation de la création : un restaurant resté « brouillon » parce que le passage en attente de paiement a échoué est
 * supprimé avec son abonnement (aucun paiement n'existe à ce stade), pour qu'une nouvelle tentative ne crée pas de doublon.
 * Ne touche JAMAIS un restaurant qui n'est pas un brouillon.
 */
export async function discardDraftRestaurant(restaurantId: string): Promise<void> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('restaurants')
    .select('id')
    .eq('id', restaurantId)
    .eq('status', 'draft')
    .maybeSingle();
  if (error || !data) return;
  await admin.from('subscriptions').delete().eq('restaurant_id', restaurantId);
  const { error: deleteError } = await admin.from('restaurants').delete().eq('id', restaurantId);
  if (deleteError) {
    logger.error('restaurant_discard_failed', { sqlState: deleteError.code });
  }
}

export type PurgeResult = 'deleted' | 'not_found' | 'not_archived' | 'blocked';

/**
 * Suppression DÉFINITIVE d'un restaurant : réservée au superadministrateur (la garde est dans l'action) et limitée aux
 * restaurants déjà archivés. Refusée (« blocked ») si des paiements ou une sponsorisation y sont rattachés : l'historique
 * financier ne disparaît jamais. Supprime les fichiers du stockage, l'abonnement puis la fiche (photos, services et menus
 * suivent par cascade).
 */
export async function purgeRestaurant(restaurantId: string): Promise<PurgeResult> {
  const admin = createAdminClient();

  const restaurant = await admin
    .from('restaurants')
    .select('id, status')
    .eq('id', restaurantId)
    .maybeSingle();
  if (restaurant.error) throw new Error(`Lecture impossible (code ${restaurant.error.code})`);
  if (!restaurant.data) return 'not_found';
  if (restaurant.data.status !== 'archived') return 'not_archived';

  const [payments, sponsorships] = await Promise.all([
    admin.from('payments').select('id', { count: 'exact', head: true }).eq('restaurant_id', restaurantId),
    admin
      .from('sponsored_restaurants')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId),
  ]);
  if (payments.error || sponsorships.error) throw new Error('Lecture des dépendances impossible');
  if ((payments.count ?? 0) > 0 || (sponsorships.count ?? 0) > 0) return 'blocked';

  const [photos, menus] = await Promise.all([
    admin
      .from('restaurant_photos')
      .select('storage_path, thumbnail_path')
      .eq('restaurant_id', restaurantId),
    admin.from('restaurant_menus').select('photo_path').eq('restaurant_id', restaurantId),
  ]);
  if (photos.error || menus.error) throw new Error('Lecture des fichiers impossible');

  const photoPaths = photos.data.flatMap((photo) =>
    photo.thumbnail_path ? [photo.storage_path, photo.thumbnail_path] : [photo.storage_path],
  );
  const menuPaths = menus.data.flatMap((menu) => (menu.photo_path ? [menu.photo_path] : []));
  if (photoPaths.length > 0) {
    const removed = await admin.storage.from('restaurant-photos').remove(photoPaths);
    if (removed.error) throw new Error('Suppression des photos impossible');
  }
  if (menuPaths.length > 0) {
    const removed = await admin.storage.from('menu-photos').remove(menuPaths);
    if (removed.error) throw new Error('Suppression des photos de menus impossible');
  }

  const subscription = await admin.from('subscriptions').delete().eq('restaurant_id', restaurantId);
  if (subscription.error) throw new Error(`Suppression impossible (code ${subscription.error.code})`);
  const deleted = await admin.from('restaurants').delete().eq('id', restaurantId);
  if (deleted.error) throw new Error(`Suppression impossible (code ${deleted.error.code})`);
  return 'deleted';
}
