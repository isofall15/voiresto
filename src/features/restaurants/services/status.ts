import type { BadgeTone } from '@/components/ui/Badge';
import type { IconName } from '@/components/ui/icon-data';
import type { RestaurantStatus, SubscriptionStatus } from '../types/restaurant';

/**
 * Présentation des statuts : une couleur ET un pictogramme distinct pour chacun (la couleur ne porte jamais seule le sens :
 * une personne qui ne lit pas reconnaît le pictogramme). Les libellés sont dans les fichiers de traduction
 * (`manageRestaurants.status.*` et `manageRestaurants.subscription.*`).
 */
export type StatusView = { tone: BadgeTone; icon: IconName };

export const RESTAURANT_STATUS_VIEW: Record<RestaurantStatus, StatusView> = {
  draft: { tone: 'info', icon: 'menu' },
  pending_payment: { tone: 'warning', icon: 'clock' },
  active: { tone: 'success', icon: 'success' },
  inactive: { tone: 'info', icon: 'eyeOff' },
  suspended: { tone: 'error', icon: 'lock' },
  archived: { tone: 'info', icon: 'close' },
};

export const SUBSCRIPTION_STATUS_VIEW: Record<SubscriptionStatus, StatusView> = {
  pending: { tone: 'warning', icon: 'clock' },
  active: { tone: 'success', icon: 'success' },
  expired: { tone: 'error', icon: 'alert' },
  suspended: { tone: 'error', icon: 'lock' },
  canceled: { tone: 'info', icon: 'close' },
  payment_failed: { tone: 'error', icon: 'error' },
};

/**
 * Le propriétaire peut-il modifier la fiche ? Non si la modération l'a suspendue ou si elle est archivée (la base le refuse
 * aussi : `private.can_edit_restaurant`).
 */
export function canEditRestaurant(status: RestaurantStatus): boolean {
  return status !== 'suspended' && status !== 'archived';
}

/**
 * Le propriétaire peut-il archiver (suppression logique) ? Tout restaurant qui lui appartient sauf un restaurant suspendu (seul
 * un administrateur lève la suspension) ou déjà archivé.
 */
export const OWNER_ARCHIVABLE_STATUSES = [
  'draft',
  'pending_payment',
  'active',
  'inactive',
] as const satisfies readonly RestaurantStatus[];

export function canArchiveRestaurant(status: RestaurantStatus): boolean {
  return (OWNER_ARCHIVABLE_STATUSES as readonly RestaurantStatus[]).includes(status);
}
