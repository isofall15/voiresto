import 'server-only';
import { revalidateTag } from 'next/cache';
import type { DbClient } from '@/lib/security/identity';
import { logger } from '@/lib/security/logger';

/**
 * Invalidation à la demande des pages PUBLIQUES d'un restaurant (page du restaurant et page de ses menus), rendues en ISR.
 *
 * Principe (docs/rendering-strategy.md, sections 2.1 et 3) : les lectures publiques d'un restaurant sont mises en cache par le cache de
 * données de Next.js sous l'étiquette « restaurant:<identifiant d'URL> » ; cette étiquette est aussi celle des pages ISR qui les lisent.
 * Toute modification qui peut changer ce que voit le public (informations, photos, menus, horaires, statut ou visibilité du restaurant,
 * abonnement) appelle `revalidateRestaurantPages` APRÈS son écriture réussie : la page est alors régénérée à la prochaine visite,
 * sans attendre les dix minutes de l'intervalle de régénération.
 *
 * Le module est neutre (dans `src/lib`) et non dans une fonctionnalité : les actions des restaurants, des photos et des menus
 * l'appellent toutes, et aucune fonctionnalité ne doit en importer une autre en cercle (CLAUDE.md, section 3). La façade du
 * dossier des restaurants (`features/restaurants/services/revalidate-public.ts`) le réexporte.
 *
 * L'invalidation ne fait JAMAIS échouer l'opération appelante : la donnée est déjà écrite, et la page se régénère d'elle-même au plus
 * tard à la fin de l'intervalle (dix minutes). Un échec est journalisé (sans donnée du restaurant).
 */

const TAG_PREFIX = 'restaurant:';

/** Identifiant d'URL valable (même format que la contrainte `restaurants_slug_check` : 3 à 80 caractères). */
export const PUBLIC_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PUBLIC_SLUG_MIN_LENGTH = 3;
export const PUBLIC_SLUG_MAX_LENGTH = 80;

export function isPublicSlug(value: string): boolean {
  return (
    value.length >= PUBLIC_SLUG_MIN_LENGTH &&
    value.length <= PUBLIC_SLUG_MAX_LENGTH &&
    PUBLIC_SLUG_PATTERN.test(value)
  );
}

/** Étiquette de cache des pages publiques d'un restaurant. */
export function restaurantPageTag(slug: string): string {
  return `${TAG_PREFIX}${slug}`;
}

/**
 * Invalide les pages publiques d'un restaurant. `expire: 0` : plus AUCUN contenu périmé n'est servi (la prochaine visite attend la
 * page régénérée), pour qu'un restaurant suspendu ou expiré disparaisse tout de suite et qu'une modification soit visible dès la
 * visite suivante. Vrai si l'invalidation a été demandée.
 */
export function revalidateRestaurantPages(slug: string | null | undefined): boolean {
  if (typeof slug !== 'string' || !isPublicSlug(slug)) return false;
  try {
    revalidateTag(restaurantPageTag(slug), { expire: 0 });
    return true;
  } catch (error) {
    logger.warn('public_pages_revalidation_failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    });
    return false;
  }
}

/**
 * Comme `revalidateRestaurantPages`, pour un appelant qui ne connaît que l'identifiant du restaurant (menus, photos, abonnement) :
 * l'identifiant d'URL est lu avec le client DE L'APPELANT (le propriétaire lit son restaurant sous la RLS ; un traitement serveur
 * passe son client administrateur). Aucune erreur n'est propagée.
 */
export async function revalidateRestaurantPagesById(client: DbClient, restaurantId: string): Promise<boolean> {
  try {
    const { data, error } = await client.from('restaurants').select('slug').eq('id', restaurantId).maybeSingle();
    if (error) {
      logger.warn('public_pages_revalidation_failed', { reason: 'slug_lookup', sqlState: error.code });
      return false;
    }
    return revalidateRestaurantPages(data?.slug);
  } catch (error) {
    logger.warn('public_pages_revalidation_failed', {
      reason: error instanceof Error ? error.name : 'unknown',
    });
    return false;
  }
}
