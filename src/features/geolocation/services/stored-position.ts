import { isValidPosition, roundPosition } from '@/lib/utils/coordinates';
import type { StoredPosition } from '../types/geolocation';

/**
 * Dernière position mémorisée SUR L'APPAREIL du visiteur (stockage local du navigateur), avec sa date : les visites suivantes
 * affichent aussitôt les restaurants proches, sans nouvelle demande d'autorisation.
 *
 *  - la position est ARRONDIE (trois décimales, environ 110 m) : jamais la position précise ;
 *  - elle reste sur l'appareil : le serveur ne la reçoit que dans une recherche, arrondie, et ne l'enregistre jamais ;
 *  - elle expire après 24 heures (au-delà, une position périmée tromperait plus qu'elle n'aiderait) ;
 *  - le visiteur peut l'effacer à tout moment (« Oublier ma position ») ;
 *  - tout accès au stockage est protégé : en navigation privée ou stockage bloqué, la mémorisation est simplement absente.
 *
 * Fonctions PURES sur le texte stocké (`parseStoredPosition`) pour les tests ; les accès au stockage sont isolés dessous.
 */

export const STORED_POSITION_KEY = 'nearesto:last-position';
/** Durée de validité : 24 heures. */
export const STORED_POSITION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Événement émis dans le même onglet à chaque changement (l'événement « storage » ne concerne que les AUTRES onglets). */
export const STORED_POSITION_EVENT = 'nearesto:position-changed';

/** Position lue dans le texte stocké (forme et bornes), sans contrôle de l'âge ; nulle si le texte est absent, illisible ou impossible. */
export function decodeStoredPosition(raw: string | null): StoredPosition | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { latitude, longitude, savedAt } = value as Record<string, unknown>;
  if (typeof latitude !== 'number' || typeof longitude !== 'number' || typeof savedAt !== 'number') {
    return null;
  }
  if (!Number.isFinite(savedAt) || !isValidPosition({ latitude, longitude })) return null;
  return { ...roundPosition({ latitude, longitude }), savedAt };
}

/** Position mémorisée valable à l'instant `now` ; nulle si le texte est invalide ou la position périmée (plus de 24 heures, ou datée du futur : horloge déréglée). */
export function parseStoredPosition(raw: string | null, now: number): StoredPosition | null {
  const position = decodeStoredPosition(raw);
  if (!position) return null;
  const age = now - position.savedAt;
  return age < -60_000 || age > STORED_POSITION_MAX_AGE_MS ? null : position;
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Texte stocké SI la position est encore valable (pour `useSyncExternalStore`), sinon nul. */
export function readStoredPositionRaw(now: number = Date.now()): string | null {
  try {
    const raw = storage()?.getItem(STORED_POSITION_KEY) ?? null;
    return parseStoredPosition(raw, now) ? raw : null;
  } catch {
    return null;
  }
}

function notify(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(STORED_POSITION_EVENT));
}

/** Mémorise une position (déjà arrondie) avec la date du jour. */
export function saveStoredPosition(
  position: { latitude: number; longitude: number },
  now: number = Date.now(),
): void {
  try {
    const rounded = roundPosition(position);
    storage()?.setItem(STORED_POSITION_KEY, JSON.stringify({ ...rounded, savedAt: now }));
  } catch {
    // Stockage plein ou bloqué : tant pis, la recherche fonctionne sans mémoire.
  }
  notify();
}

/** Efface la position mémorisée. */
export function clearStoredPosition(): void {
  try {
    storage()?.removeItem(STORED_POSITION_KEY);
  } catch {
    // Rien à faire : sans stockage, il n'y a rien à effacer.
  }
  notify();
}

/** Abonnement aux changements (même onglet et autres onglets), pour `useSyncExternalStore`. */
export function subscribeToStoredPosition(onChange: () => void): () => void {
  window.addEventListener(STORED_POSITION_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(STORED_POSITION_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}
