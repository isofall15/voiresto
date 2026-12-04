/**
 * Types et constantes de la recherche géographique, PARTAGÉS par le serveur et le navigateur : aucun import de bibliothèque
 * (pas de Zod : le navigateur ne doit pas l'embarquer).
 */

/** Taille d'une page de résultats : DIX, imposée par la base, par le serveur et par le client (jamais davantage). */
export const SEARCH_PAGE_SIZE = 10;

/**
 * Profondeur maximale d'une recherche : cinquante résultats (cinq pages). Proposition de la question ouverte 18 : au-delà, mieux vaut
 * préciser la recherche (zone, nom) que parcourir la liste. Cela borne le coût du curseur et rend l'énumération de la plateforme
 * page après page inutile.
 */
export const SEARCH_MAX_DEPTH = 50;

/** Longueur minimale d'un nom cherché (l'index de trigrammes n'aide pas en deçà). */
export const SEARCH_NAME_MIN_LENGTH = 3;
export const SEARCH_NAME_MAX_LENGTH = 60;
export const SEARCH_NEIGHBORHOOD_MAX_LENGTH = 120;

/**
 * Budget de poids d'une réponse de recherche, en octets AVANT compression : dix restaurants dans le PIRE cas (nom de 120 caractères
 * en alphabet à deux octets, identifiant d'URL de 80 caractères, adresse signée très longue, curseur de taille maximale). Une page
 * typique pèse environ 6 Kio (docs/scalability.md, section 9 : « dix résultats au plus, réponse JSON minimale »).
 */
export const SEARCH_RESPONSE_MAX_BYTES = 12 * 1024;

/** Un restaurant dans les résultats : le strict nécessaire pour la carte (aucune donnée privée). */
export type SearchResultView = {
  id: string;
  slug: string;
  name: string;
  /** Adresse signée (une heure) de la miniature de la photo principale ; nulle sans photo. */
  thumbnailUrl: string | null;
  /** Distance en mètres depuis la position du visiteur ; NULLE sans position précise (zone, localisation par IP). */
  distanceMeters: number | null;
  /** Indicatif (chiffres, sans « + ») et numéro national, pour le lien WhatsApp. */
  phoneCountryCode: string;
  phoneNumber: string;
  /** Présent seulement sur le restaurant mis en avant (marqué « Sponsorisé » à l'écran). */
  sponsored?: true;
};

/** Une page de résultats. */
export type SearchPageView = {
  results: SearchResultView[];
  /** Curseur opaque de la page suivante ; nul à la fin (ou à la profondeur maximale). */
  nextCursor: string | null;
  /** Présent seulement pour une recherche par localisation APPROXIMATIVE (adresse IP) : jamais de distance affichée. */
  approximate?: { city: string | null };
};

/** Codes d'erreur de l'API de recherche que le navigateur sait expliquer. */
export type SearchErrorCode =
  | 'RATE_LIMITED'
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'NETWORK'
  | 'INTERNAL';
