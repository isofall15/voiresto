import type { Database } from '@/lib/supabase/database.types';

type SubscriptionStatus = Database['public']['Enums']['subscription_status'];
type PaymentStatus = Database['public']['Enums']['payment_status'];
type RestaurantStatus = Database['public']['Enums']['restaurant_status'];

/**
 * Machines d'états de l'abonnement et du paiement (docs/payments.md, section 9). Ces tables sont la COPIE EXACTE de celles de la
 * base (fonctions `private.subscription_next_status` et `private.payment_next_status`, migration 20261124120000) : la base
 * applique, ce code sert à l'affichage et aux tests, et `state-machine.test.ts` lit la migration pour vérifier qu'elles
 * n'ont pas dérivé. Toute combinaison absente est INTERDITE.
 */

export type SubscriptionEvent =
  'payment_succeeded' | 'payment_failed' | 'period_elapsed' | 'suspend' | 'reinstate' | 'cancel';

export type PaymentEventName =
  'succeeded' | 'failed' | 'canceled' | 'refund_partial' | 'refund_full';

type SubscriptionTransition = {
  readonly from: SubscriptionStatus;
  readonly event: SubscriptionEvent;
  readonly to: SubscriptionStatus;
};

export const SUBSCRIPTION_TRANSITIONS: readonly SubscriptionTransition[] = [
  { from: 'pending', event: 'payment_succeeded', to: 'active' },
  { from: 'pending', event: 'payment_failed', to: 'payment_failed' },
  { from: 'payment_failed', event: 'payment_succeeded', to: 'active' },
  { from: 'payment_failed', event: 'payment_failed', to: 'payment_failed' },
  { from: 'active', event: 'payment_succeeded', to: 'active' },
  { from: 'active', event: 'payment_failed', to: 'active' },
  { from: 'active', event: 'period_elapsed', to: 'expired' },
  { from: 'active', event: 'suspend', to: 'suspended' },
  { from: 'active', event: 'cancel', to: 'canceled' },
  { from: 'expired', event: 'payment_succeeded', to: 'active' },
  { from: 'expired', event: 'payment_failed', to: 'expired' },
  { from: 'expired', event: 'suspend', to: 'suspended' },
  { from: 'expired', event: 'cancel', to: 'canceled' },
  { from: 'suspended', event: 'payment_succeeded', to: 'suspended' },
  { from: 'suspended', event: 'payment_failed', to: 'suspended' },
  { from: 'suspended', event: 'reinstate', to: 'active' },
  { from: 'suspended', event: 'cancel', to: 'canceled' },
  { from: 'canceled', event: 'payment_succeeded', to: 'active' },
  { from: 'canceled', event: 'payment_failed', to: 'canceled' },
];

type PaymentTransition = {
  readonly from: PaymentStatus;
  readonly event: PaymentEventName;
  readonly to: PaymentStatus;
};

export const PAYMENT_TRANSITIONS: readonly PaymentTransition[] = [
  { from: 'pending', event: 'succeeded', to: 'succeeded' },
  { from: 'pending', event: 'failed', to: 'failed' },
  { from: 'pending', event: 'canceled', to: 'canceled' },
  { from: 'failed', event: 'succeeded', to: 'succeeded' },
  { from: 'canceled', event: 'succeeded', to: 'succeeded' },
  { from: 'succeeded', event: 'refund_partial', to: 'partially_refunded' },
  { from: 'succeeded', event: 'refund_full', to: 'refunded' },
  { from: 'partially_refunded', event: 'refund_partial', to: 'partially_refunded' },
  { from: 'partially_refunded', event: 'refund_full', to: 'refunded' },
];

/** État d'arrivée d'un événement de l'abonnement, ou `null` si la transition est interdite. */
export function nextSubscriptionStatus(
  from: SubscriptionStatus,
  event: SubscriptionEvent,
): SubscriptionStatus | null {
  return SUBSCRIPTION_TRANSITIONS.find((t) => t.from === from && t.event === event)?.to ?? null;
}

/** État d'arrivée d'un événement du paiement, ou `null` si la transition est interdite (l'événement est alors ignoré). */
export function nextPaymentStatus(
  from: PaymentStatus,
  event: PaymentEventName,
): PaymentStatus | null {
  return PAYMENT_TRANSITIONS.find((t) => t.from === from && t.event === event)?.to ?? null;
}

/** Restaurants dont l'abonnement peut se payer (le premier paiement active un restaurant « en attente de paiement »). */
export const PAYABLE_RESTAURANT_STATUSES = [
  'pending_payment',
  'active',
] as const satisfies readonly RestaurantStatus[];

/**
 * Peut-on démarrer un paiement ? Même règle que `begin_subscription_payment` : restaurant en attente de paiement ou actif, ou
 * restaurant « inactif » dont l'abonnement est « expiré » (désactivé par l'expiration : le propriétaire garde l'accès à son espace et
 * peut renouveler à tout moment, cahier 6.3, phase 19) ; et abonnement autre que « suspended » (la levée d'une suspension est une
 * décision de l'administration). Un restaurant « inactif » dont l'abonnement n'est pas expiré (désactivé volontairement) ne se paie pas.
 */
export function canStartPayment(
  restaurant: RestaurantStatus,
  subscription: SubscriptionStatus,
): boolean {
  const payableRestaurant =
    (PAYABLE_RESTAURANT_STATUSES as readonly RestaurantStatus[]).includes(restaurant) ||
    (restaurant === 'inactive' && subscription === 'expired');
  return (
    payableRestaurant &&
    subscription !== 'suspended' &&
    nextSubscriptionStatus(subscription, 'payment_succeeded') !== null
  );
}
