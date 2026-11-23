import type { LatLng } from '@/lib/utils/coordinates';

/**
 * Issue d'une demande de position, avec les quatre cas que l'interface doit expliquer :
 *  - `granted` : position obtenue (déjà ARRONDIE : la position précise ne sort jamais de la demande) ;
 *  - `denied` : le visiteur a refusé (ou l'autorisation est bloquée dans les réglages du navigateur) ;
 *  - `unavailable` : le navigateur n'a pas pu déterminer la position (pas de signal, service de localisation éteint) ;
 *  - `timeout` : la position a mis trop de temps à répondre ;
 *  - `unsupported` : le navigateur ne sait pas donner la position (ou la page n'est pas dans un contexte sécurisé).
 */
export type GeolocationOutcome =
  | { status: 'granted'; position: LatLng }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'timeout' }
  | { status: 'unsupported' };

export type GeolocationFailure = Exclude<GeolocationOutcome['status'], 'granted'>;

/** Dernière position mémorisée sur l'appareil, avec la date de l'enregistrement (millisecondes depuis 1970). */
export type StoredPosition = LatLng & { savedAt: number };
