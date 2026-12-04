import type { Database } from '@/lib/supabase/database.types';
import type { Locale } from '@/i18n/config';

/** Statut d'un restaurant (énumération `restaurant_status` de la base) : cycle de vie décrit dans docs/database.md, section 0.4. */
export type RestaurantStatus = Database['public']['Enums']['restaurant_status'];

/** Statut d'un abonnement (énumération `subscription_status` de la base). */
export type SubscriptionStatus = Database['public']['Enums']['subscription_status'];

export const RESTAURANT_STATUSES = [
  'draft',
  'pending_payment',
  'active',
  'inactive',
  'suspended',
  'archived',
] as const satisfies readonly RestaurantStatus[];

export const SUBSCRIPTION_STATUSES = [
  'pending',
  'active',
  'expired',
  'suspended',
  'canceled',
  'payment_failed',
] as const satisfies readonly SubscriptionStatus[];

/** Photo affichable : adresse signée à durée limitée (les seaux sont privés) et texte alternatif. */
export type RestaurantPhotoView = { url: string; alt: string };

/** Ce que la carte d'un restaurant montre sur le tableau de bord. */
export type RestaurantSummary = {
  id: string;
  name: string;
  status: RestaurantStatus;
  /** Statut de l'abonnement ; nul si la ligne n'est pas lisible. */
  subscriptionStatus: SubscriptionStatus | null;
  /** Photo principale (miniature) ; nulle s'il n'y en a pas. */
  photo: RestaurantPhotoView | null;
};

/** Fiche d'un restaurant telle que le propriétaire la consulte et la modifie. */
export type RestaurantDetail = {
  id: string;
  name: string;
  description: string | null;
  status: RestaurantStatus;
  subscriptionStatus: SubscriptionStatus | null;
  phoneCountryCode: string;
  phoneNumber: string;
  countryId: string;
  /** Unités choisies, du niveau le plus haut au plus bas (dans l'ordre de la hiérarchie du pays). */
  unitIds: string[];
  manualLocality: string | null;
  neighborhood: string;
  latitude: number;
  longitude: number;
  /** Présent si l'administration a désactivé le restaurant (ni paiement ni renouvellement ne le réactive). */
  adminHold?: boolean;
  /** Langue principale des textes saisis (description, plats). */
  primaryLocale?: Locale;
};

/** Réponses de l'assistant, en TEXTE (ce que la personne a tapé ou choisi) : valeur de départ d'un brouillon ou d'une modification. */
export type RestaurantFormValues = {
  name: string;
  description: string;
  /** Langue des textes ; absente tant que rien n'est choisi (la langue de la page est alors proposée). */
  primaryLocale?: Locale | undefined;
  /** Pays du numéro (code ISO à deux lettres) : sert à retrouver l'indicatif dans la liste. */
  phoneCountry: string;
  phoneNumber: string;
  countryId: string;
  unitIds: string[];
  manualLocality: string;
  neighborhood: string;
  latitude: string;
  longitude: string;
};

export const EMPTY_FORM_VALUES: RestaurantFormValues = {
  name: '',
  description: '',
  phoneCountry: '',
  phoneNumber: '',
  countryId: '',
  unitIds: [],
  manualLocality: '',
  neighborhood: '',
  latitude: '',
  longitude: '',
};

/** Étapes de l'assistant : identité, contact, lieu, position GPS. */
export const WIZARD_STEPS = [1, 2, 3, 4] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];
