import type { Database } from '@/lib/supabase/database.types';
import type { PaymentMethod } from '@/lib/payments/methods';

export type PaymentStatus = Database['public']['Enums']['payment_status'];
export type SubscriptionStatus = Database['public']['Enums']['subscription_status'];
export type RestaurantStatus = Database['public']['Enums']['restaurant_status'];

/** Durée pendant laquelle une tentative « en attente » bloque la suivante ; au-delà, elle est considérée comme abandonnée. */
export const PENDING_PAYMENT_TTL_MINUTES = 30;

/** Prix d'un mois d'abonnement dans la devise du pays du restaurant, relu dans `pricing_plans` (jamais saisi). */
export type SubscriptionPrice = {
  amountMinor: number;
  currencyCode: string;
  /** Décimales de la devise (0 pour le franc CFA). */
  decimals: number;
};

/** Ce qu'un paiement finance. */
export type PaymentPurpose = 'subscription' | 'sponsorship';

/** La partie « Mise en avant » d'une carte : présente seulement pour un restaurant visible du public. */
export type SponsorshipOffer = {
  /** Fin de la mise en avant en cours ou à venir (ISO 8601) ; nulle sinon. */
  activeUntil: string | null;
  /** Prix d'un mois ; nul tant que le propriétaire ne l'a pas fixé (la mise en avant n'est alors pas en vente). */
  price: SubscriptionPrice | null;
  /** Référence d'une tentative récente encore en attente. */
  pendingReference: string | null;
};

/** Ce que la carte d'un restaurant montre sur la page « Abonnements ». */
export type SubscriptionCardData = {
  restaurantId: string;
  name: string;
  restaurantStatus: RestaurantStatus;
  subscriptionStatus: SubscriptionStatus;
  /** Échéance en cours (ISO 8601) ; nulle si jamais payé. */
  expiresAt: string | null;
  /** « Payer » (premier paiement) ou « Renouveler » ; nul si le restaurant ne peut pas se payer. */
  action: 'pay' | 'renew' | null;
  price: SubscriptionPrice | null;
  /** Moyens que le restaurateur peut utiliser (actifs pour le pays ET encaissés par un prestataire activé). */
  methods: PaymentMethod[];
  /** Référence d'une tentative récente encore en attente : un nouveau paiement est alors refusé. */
  pendingReference: string | null;
  /** Vrai si aucun prestataire de paiement n'est activé dans cet environnement. */
  paymentsClosed: boolean;
  /**
   * Vrai si le prestataire qui encaisserait ce restaurant reçoit le nom et l'e-mail du restaurateur : l'interface l'en informe avant
   * de payer. Absent = faux.
   */
  sharesIdentity?: boolean;
  /** Présent si l'administration a désactivé le restaurant : aucun paiement n'est alors accepté. */
  adminHold?: boolean;
  /** Présent si le restaurant peut se mettre en avant. */
  sponsorship?: SponsorshipOffer;
};

/** Une ligne de l'historique des paiements, déjà préparée pour l'affichage. */
export type PaymentRow = {
  reference: string;
  restaurantName: string;
  status: PaymentStatus;
  amountMinor: number;
  currencyCode: string;
  decimals: number;
  method: PaymentMethod | null;
  /** Date de la tentative (ISO 8601). */
  initiatedAt: string;
  /** Présent pour une mise en avant ; absent = abonnement. */
  purpose?: 'sponsorship';
};

/** Le paiement affiché sur la page de retour : lu dans la base, jamais déduit de l'adresse. */
export type PaymentView = PaymentRow & {
  restaurantId: string;
  failureCode: string | null;
  /** Fin de la période payée (ISO 8601), pour un paiement confirmé. */
  coversTo: string | null;
};

/** Résultat du démarrage d'un paiement, renvoyé au navigateur (aucune erreur technique, aucun détail du prestataire). */
export type StartPaymentResult =
  | { outcome: 'redirect'; redirectUrl: string; reference: string; paymentId: string }
  | { outcome: 'in_progress'; reference: string }
  | {
      outcome: 'unavailable';
      reason:
        | 'no_provider'
        | 'no_price'
        | 'method_unavailable'
        | 'not_payable'
        | 'not_eligible'
        | 'price_changed'
        | 'provider_error';
    };
