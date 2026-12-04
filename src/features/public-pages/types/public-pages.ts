import type { MealService } from '@/features/menus/types/menu';
import type { Locale } from '@/i18n/config';

/**
 * Types et constantes des pages publiques (prompt 17). Modules partagés par le serveur et le navigateur : aucune bibliothèque.
 *
 * Le « cliché » d'un restaurant (`PublicRestaurantSnapshot`) est ce que la base montre à un VISITEUR : les colonnes des vues
 * publiques, jamais le propriétaire, le statut, l'abonnement ni la position précise du restaurant. Il est mis en cache (JSON), sans
 * rien de propre à la langue : les noms de zones gardent leurs traductions, la page choisit celle de la langue du visiteur.
 */

/**
 * Intervalle de régénération (secondes) des pages de restaurants et de menus : dix minutes (docs/rendering-strategy.md, section 2.1).
 * Les segments de route Next.js exigent un LITTÉRAL (`export const revalidate = 600`) : un test vérifie que les pages écrivent
 * exactement cette valeur.
 */
export const PUBLIC_REVALIDATE_SECONDS = 600;

/**
 * Validité des adresses signées des images des pages publiques (secondes) : 24 heures. Une page ISR peut être servie après son
 * intervalle de régénération (contenu « périmé pendant la régénération ») : ses adresses d'images doivent rester valables plus
 * longtemps que cette fenêtre. `expireTime` (next.config.ts) la borne à six heures, ce qui laisse une marge de dix-huit heures.
 */
export const PUBLIC_IMAGE_URL_SECONDS = 24 * 60 * 60;

/** Photos d'un restaurant montrées sur sa page : huit au plus (limite de la base). */
export const PUBLIC_MAX_PHOTOS = 8;

/** Plats montrés par service sur la page du restaurant (la page des menus les montre tous). */
export const RESTAURANT_PAGE_MENU_PREVIEW = 4;

/** Une unité de la localisation (région, département, commune...) avec ses traductions. */
export type PublicPlaceName = { name: string; translations: Record<string, unknown> };

export type PublicPhoto = {
  id: string;
  alt: string;
  isPrimary: boolean;
  position: number;
  width: number;
  height: number;
  /** Adresse signée de la miniature (400 px) ; nulle si le stockage n'a pas pu la signer. */
  thumbnailUrl: string | null;
  /** Adresse signée de la photo (1 200 px au plus). */
  fullUrl: string | null;
};

export type PublicDish = {
  id: string;
  name: string;
  description: string | null;
  /** Adresse signée de la miniature carrée ; nulle sans photo. */
  photoUrl: string | null;
};

export type PublicService = {
  id: string;
  kind: MealService;
  /** « HH:MM » (heure locale du restaurant), ou nul si le restaurateur n'a pas réglé d'horaires. */
  startTime: string | null;
  endTime: string | null;
  menus: PublicDish[];
};

export type PublicRestaurantSnapshot = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  /** Langue principale des textes du restaurateur (description, plats) : elle fixe leur sens de lecture. */
  primaryLocale?: Locale;
  /** Fuseau IANA du restaurant (« Africa/Dakar ») : sert à l'indicateur « ouvert maintenant ». */
  timezone: string;
  phoneCountryCode: string;
  phoneNumber: string;
  neighborhood: string;
  manualLocality: string | null;
  place: {
    country: PublicPlaceName | null;
    region: PublicPlaceName | null;
    department: PublicPlaceName | null;
    arrondissement: PublicPlaceName | null;
    commune: PublicPlaceName | null;
    locality: PublicPlaceName | null;
  };
  photos: PublicPhoto[];
  /** Les services ACTIFS seulement, dans l'ordre de la journée (petit déjeuner, déjeuner, goûter, dîner). */
  services: PublicService[];
};
