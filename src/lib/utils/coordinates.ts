/**
 * Arrondi des coordonnées du VISITEUR (recherche de proximité, prompt 16).
 *
 * Trois décimales de degré valent environ 110 m : assez pour classer des restaurants par proximité, trop peu pour désigner
 * une maison. L'arrondi sert deux buts : la VIE PRIVÉE (la position précise ne quitte jamais l'appareil, ne s'écrit dans aucun
 * journal ni aucune clé de cache) et le CACHE (les visiteurs d'un même quartier partagent la même réponse). Le navigateur
 * arrondit avant d'envoyer ; le serveur arrondit de nouveau avant de consulter la base (ne jamais faire confiance au client).
 *
 * Module PUR, sans dépendance : utilisé par le navigateur et par le serveur.
 */

/** Nombre de décimales conservées pour la position d'un visiteur (≈ 110 m). */
export const VISITOR_COORDINATE_DECIMALS = 3;

/** Nombre de décimales de la position APPROXIMATIVE déduite de l'adresse IP (≈ 1,1 km) : encore plus grossière. */
export const APPROXIMATE_COORDINATE_DECIMALS = 2;

/** Arrondit une coordonnée (degrés décimaux) ; jamais « -0 » (qui s'écrirait « -0 » dans une adresse). */
export function roundCoordinate(value: number, decimals: number = VISITOR_COORDINATE_DECIMALS): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

export type LatLng = { latitude: number; longitude: number };

/** Arrondit une position de visiteur (latitude et longitude). */
export function roundPosition(position: LatLng, decimals: number = VISITOR_COORDINATE_DECIMALS): LatLng {
  return {
    latitude: roundCoordinate(position.latitude, decimals),
    longitude: roundCoordinate(position.longitude, decimals),
  };
}

/** Vrai si la latitude et la longitude sont des nombres finis dans leurs bornes. */
export function isValidPosition(position: LatLng): boolean {
  return (
    Number.isFinite(position.latitude) &&
    Number.isFinite(position.longitude) &&
    Math.abs(position.latitude) <= 90 &&
    Math.abs(position.longitude) <= 180
  );
}
