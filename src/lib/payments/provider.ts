import type { PaymentMethod } from './methods';
import type { PaymentEvent } from './webhook-event';

export type { PaymentEvent, PaymentEventType } from './webhook-event';

/**
 * Interface commune à tous les prestataires de paiement (docs/payments.md, section 4). La logique d'abonnement ne connaît QUE
 * cette interface : ajouter un prestataire n'y change rien.
 */

export type ProviderSupportInput = {
  method: PaymentMethod;
  /** Code ISO 3166-1 alpha-2 du pays du restaurant, en majuscules. */
  countryIso2: string;
  /** Code ISO 4217 de la devise du pays. */
  currencyCode: string;
};

export type CreatePaymentInput = {
  /** Référence interne unique (« PAY-… ») : le prestataire la renvoie dans ses notifications. */
  internalReference: string;
  /** Montant en unité minimale de la devise, calculé par le serveur. */
  amountMinor: number;
  currencyCode: string;
  method: PaymentMethod;
  countryIso2: string;
  /** Libellé affiché au payeur chez le prestataire (sans donnée personnelle). */
  description: string;
  /** Adresse de retour du payeur après le paiement (page de retour du site). */
  returnUrl: string;
  /**
   * Identité du payeur, SEULEMENT pour un prestataire qui l'exige (`collectsCustomerIdentity`) : le nom et l'adresse e-mail du
   * restaurateur lui-même, lus dans son profil au moment du paiement (décision du propriétaire du 24/11/2026). Jamais journalisée,
   * jamais enregistrée dans les tables de paiement.
   */
  customer?: { name: string; email: string };
};

export type CreatedPayment = {
  /** Référence du paiement chez le prestataire. */
  providerReference: string;
  /** Adresse où envoyer le payeur (https, ou l'adresse du site en local). */
  redirectUrl: string;
};

/** Résultat du contrôle d'un webhook : le motif sert aux journaux uniquement, il n'est JAMAIS renvoyé au prestataire. */
export type WebhookVerification =
  | { valid: true }
  | {
      valid: false;
      reason:
        | 'missing_signature'
        | 'missing_timestamp'
        | 'bad_timestamp'
        | 'stale_timestamp'
        | 'bad_signature';
    };

export type VerifyWebhookInput = {
  /** Corps BRUT de la requête : la signature porte sur ces octets exacts (jamais sur un JSON relu). */
  rawBody: string;
  headers: Headers;
  now: Date;
};

export type RefundInput = {
  internalReference: string;
  providerReference: string;
  amountMinor: number;
  currencyCode: string;
  reason?: string;
};

export interface PaymentProvider {
  /** Code stable du prestataire (`payments.provider_code`) : minuscules, chiffres et tirets bas. */
  readonly code: string;
  /**
   * Vrai si le prestataire exige le nom et l'adresse e-mail du payeur pour créer un paiement : le serveur les lit alors dans le
   * profil du restaurateur et l'interface l'en informe avant de payer. Absent ou faux : aucune identité n'est transmise.
   */
  readonly collectsCustomerIdentity?: boolean;
  /** Ce prestataire sait-il encaisser ce moyen de paiement dans ce pays ? */
  supports(input: ProviderSupportInput): boolean;
  createPayment(input: CreatePaymentInput): Promise<CreatedPayment>;
  /** Contrôle l'authenticité (signature en temps constant) et la fraîcheur (horodatage) d'un webhook. Ne lève jamais d'erreur. */
  verifyWebhook(input: VerifyWebhookInput): WebhookVerification;
  /**
   * Traduit le corps (déjà authentifié) en événement normalisé et EXPURGÉ ; lève `MalformedEventError` s'il est illisible, et
   * `IgnoredEventError` s'il est valide mais ne concerne pas un paiement d'abonnement (retrait, transfert, événement de test...) :
   * la route répond alors 200 sans rien appliquer.
   */
  interpretEvent(rawBody: string): PaymentEvent;
  /** Facultatif : seulement si le prestataire permet de rembourser. */
  refund?(input: RefundInput): Promise<{ providerRefundReference: string }>;
}

/** Notification illisible ou hors format (réponse 400, après une signature valide). */
export class MalformedEventError extends Error {
  constructor(message = 'Événement de paiement illisible') {
    super(message);
    this.name = 'MalformedEventError';
  }
}

/** Notification authentique et lisible, mais sans objet pour un paiement d'abonnement (réponse 200, aucun effet). */
export class IgnoredEventError extends Error {
  constructor(message = 'Événement de prestataire sans objet pour un paiement') {
    super(message);
    this.name = 'IgnoredEventError';
  }
}

/** Le prestataire n'a pas pu créer le paiement (réseau, refus, réponse inattendue). Le détail reste dans les journaux. */
export class ProviderUnavailableError extends Error {
  constructor(message = 'Prestataire de paiement indisponible') {
    super(message);
    this.name = 'ProviderUnavailableError';
  }
}
