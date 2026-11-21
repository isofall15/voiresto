import type { GeoBounds, GeoPointWarning } from '../types/geography';

/**
 * Marge (degrés, environ 55 km) autour de l'emprise du pays : tolérance de la généralisation de l'emprise et des
 * frontières. Un point proche d'une frontière n'est jamais signalé (docs/geography-strategy.md, section 9).
 */
export const BOUNDS_MARGIN_DEGREES = 0.5;

function isInside(latitude: number, longitude: number, bounds: GeoBounds): boolean {
  return (
    longitude >= bounds.west - BOUNDS_MARGIN_DEGREES &&
    longitude <= bounds.east + BOUNDS_MARGIN_DEGREES &&
    latitude >= bounds.south - BOUNDS_MARGIN_DEGREES &&
    latitude <= bounds.north + BOUNDS_MARGIN_DEGREES
  );
}

/**
 * Plausibilité d'un point GPS par rapport à l'emprise du pays. Renvoie des AVERTISSEMENTS (liste vide : rien à signaler) :
 *  - `outside_country` : le point est manifestement hors du pays ;
 *  - `maybe_swapped` : en plus, le point échangé (longitude à la place de la latitude) tomberait DANS le pays : inversion
 *    probable des deux champs.
 * Sans emprise connue pour le pays, aucun contrôle n'est possible : aucun avertissement.
 */
export function checkPointPlausibility(
  point: { latitude: number; longitude: number },
  bounds: GeoBounds | null,
): GeoPointWarning[] {
  if (!bounds) return [];
  if (isInside(point.latitude, point.longitude, bounds)) return [];
  const warnings: GeoPointWarning[] = ['outside_country'];
  // Échange latitude et longitude : valable seulement si la valeur échangée reste dans les bornes d'une latitude.
  if (Math.abs(point.longitude) <= 90 && isInside(point.longitude, point.latitude, bounds)) {
    warnings.push('maybe_swapped');
  }
  return warnings;
}
