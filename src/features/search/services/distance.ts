import type { Locale } from '@/i18n/config';

/**
 * Format d'une distance, selon la langue : en MÈTRES sous un kilomètre, en KILOMÈTRES au-delà.
 *
 * Précision volontairement modeste : la position du visiteur est arrondie à 110 m environ, afficher « 237 m » serait une fausse
 * exactitude. Les mètres sont arrondis à la dizaine (minimum 10 m) ; les kilomètres ont une décimale sous 10 km, aucune ensuite.
 * Les chiffres sont toujours LATINS (0 à 9), y compris en arabe (docs/architecture.md, question 26) : lisibilité et cohérence avec
 * les numéros de téléphone. Les unités viennent de `Intl` : « 250 m », « 1,2 km » (fr), « 250 m », « 1.2 km » (en).
 *
 * Module PUR : aucune dépendance au navigateur ni au serveur.
 */

/** Distance minimale affichée : en deçà, « 10 m » (une valeur de 0 laisserait croire à une position exacte). */
const MIN_METERS = 10;
const METERS_PER_KILOMETER = 1000;

/** Étiquette Intl : chiffres latins pour toutes les langues (l'arabe aussi). */
function intlTag(locale: Locale): string {
  return locale === 'ar' ? 'ar-u-nu-latn' : locale;
}

type DistanceParts = { unit: 'meter' | 'kilometer'; value: number };

/** Valeur et unité à afficher pour une distance en mètres (valeur arrondie, jamais négative). */
export function distanceParts(meters: number): DistanceParts {
  const safe = Number.isFinite(meters) && meters > 0 ? meters : 0;
  const roundedMeters = Math.max(MIN_METERS, Math.round(safe / 10) * 10);

  if (roundedMeters < METERS_PER_KILOMETER) return { unit: 'meter', value: roundedMeters };

  const kilometers = safe / METERS_PER_KILOMETER;
  // Une décimale sous 10 km, des kilomètres entiers ensuite.
  return {
    unit: 'kilometer',
    value: kilometers < 10 ? Math.round(kilometers * 10) / 10 : Math.round(kilometers),
  };
}

/** Distance formatée pour la langue : « 250 m », « 1,2 km », « 15 km ». */
export function formatDistance(meters: number, locale: Locale): string {
  const { unit, value } = distanceParts(meters);
  return new Intl.NumberFormat(intlTag(locale), {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits: unit === 'kilometer' && value < 10 ? 1 : 0,
  }).format(value);
}
