import 'server-only';
import { loadPrimaryPhotos } from '@/features/restaurant-photos/queries/photo-views';
import type { Locale } from '@/i18n/config';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import type { RestaurantSummary, SubscriptionStatus } from '../types/restaurant';

/** Ordre d'affichage : les restaurants archivés passent après les autres. */
function byDisplayOrder(a: { status: string; created_at: string }, b: { status: string; created_at: string }) {
  const archivedA = a.status === 'archived' ? 1 : 0;
  const archivedB = b.status === 'archived' ? 1 : 0;
  return archivedA - archivedB || b.created_at.localeCompare(a.created_at);
}

/**
 * Restaurants du restaurateur connecté, pour les cartes du tableau de bord. Authentifie l'appelant (garde obligatoire d'une page
 * privée), puis lit avec SON client : la RLS ne lui renvoie que ses restaurants, et la lecture est en plus limitée à son
 * identifiant. Aucune limite de nombre : un restaurateur gère autant de restaurants qu'il le souhaite (cahier, partie 4.2), chacun
 * avec sa fiche et son abonnement. Les photos principales sont des miniatures signées (seaux privés).
 */
export async function listOwnerRestaurants(locale: Locale): Promise<RestaurantSummary[]> {
  const auth = await requireUserOrRedirect(locale);

  const { data, error } = await auth.supabase
    .from('restaurants')
    .select('id, name, status, created_at, subscriptions(status)')
    .eq('owner_id', auth.userId);
  if (error) throw new Error(`Lecture des restaurants impossible (code ${error.code})`);

  const rows = [...data].sort(byDisplayOrder);
  const photos = await loadPrimaryPhotos(
    auth.supabase,
    rows.map((row) => row.id),
  );

  return rows.map((row) => {
    // Un abonnement par restaurant : la relation est un objet (ou, selon les types générés, une liste d'un élément).
    const subscription = Array.isArray(row.subscriptions) ? row.subscriptions[0] : row.subscriptions;
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      subscriptionStatus: (subscription?.status ?? null) as SubscriptionStatus | null,
      photo: photos.get(row.id) ?? null,
    };
  });
}
