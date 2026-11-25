/**
 * Types de la fonctionnalité « notifications ». Les types de notification et les canaux sont ceux de la base (enum
 * `notification_type` et `notification_channel`) : la liste ci-dessous ne retient que ceux que l'interface sait afficher.
 */

/** Types de notification produits par la phase 19 (expiration des abonnements). */
export const SUBSCRIPTION_NOTIFICATION_TYPES = [
  'subscription_expiring',
  'subscription_expired',
  'restaurant_reactivated',
] as const;

export type SubscriptionNotificationType = (typeof SUBSCRIPTION_NOTIFICATION_TYPES)[number];

/** Types connus de la base (les autres ne sont pas encore produits : l'interface affiche alors un texte neutre). */
export type NotificationType =
  SubscriptionNotificationType | 'payment_succeeded' | 'payment_failed' | 'restaurant_suspended';

/** Une notification de l'application, telle que l'interface l'affiche. Aucune donnée personnelle. */
export type NotificationItem = {
  id: string;
  type: NotificationType;
  /** Nom du restaurant concerné (lu sous la RLS : le propriétaire lit ses restaurants), ou null. */
  restaurantName: string | null;
  /** Identifiant du restaurant : sert au lien « Abonnements » ; jamais affiché. */
  restaurantId: string | null;
  /** Jours restants avant l'échéance (rappels), sinon null. */
  days: number | null;
  /** Échéance de l'abonnement (ISO 8601), si le message en porte une. */
  expiresAt: string | null;
  readAt: string | null;
  createdAt: string;
};

/** Combien de notifications le centre affiche (les plus récentes). */
export const NOTIFICATION_LIST_LIMIT = 50;

/** Intervalle entre deux interrogations du compteur, en millisecondes. */
export const UNREAD_POLL_INTERVAL_MS = 60_000;
