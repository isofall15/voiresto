'use client';

import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { LatLng } from '@/lib/utils/coordinates';
import type { GeolocationFailure } from '../types/geolocation';
import { GEOLOCATION_OPTIONS, REFRESH_OPTIONS, requestPosition } from './request-position';
import {
  clearStoredPosition,
  decodeStoredPosition,
  readStoredPositionRaw,
  saveStoredPosition,
  subscribeToStoredPosition,
} from './stored-position';

/**
 * État de la position du visiteur :
 *  - `idle` : aucune position (rien de mémorisé, rien demandé) ;
 *  - `locating` : demande en cours (le navigateur peut afficher sa demande d'autorisation) ;
 *  - `ready` : une position est disponible (mesure fraîche ou position mémorisée, voir `source`) ;
 *  - `denied`, `unavailable`, `timeout`, `unsupported` : la dernière demande a échoué ; une position mémorisée antérieure reste
 *    utilisable (`position` non nulle), l'interface explique l'échec sans perdre les résultats déjà affichés.
 */
export type GeolocationPhase = 'idle' | 'locating' | 'ready' | GeolocationFailure;

export type GeolocationState = {
  phase: GeolocationPhase;
  position: LatLng | null;
  /** Date (millisecondes) de la position MÉMORISÉE ; nulle si la position vient d'être mesurée ou s'il n'y en a pas. */
  savedAt: number | null;
  source: 'device' | 'saved' | null;
};

type Attempt = { phase: 'idle' | 'locating' | GeolocationFailure | 'ready'; position: LatLng | null };

const IDLE: Attempt = { phase: 'idle', position: null };

/**
 * Hook de géolocalisation. La demande d'autorisation du navigateur n'est faite QUE par `locate()`, appelée depuis un geste du visiteur
 * (clic). La position mémorisée (stockage local, 24 heures au plus) est lue SANS demande : elle sert aux visites suivantes. Lecture
 * du stockage par `useSyncExternalStore` : vide pendant le rendu serveur et le premier rendu du navigateur (pas de décalage
 * d'hydratation), puis la valeur réelle.
 */
export function useGeolocation(): GeolocationState & { locate: () => void; forget: () => void } {
  const raw = useSyncExternalStore(subscribeToStoredPosition, () => readStoredPositionRaw(), () => null);
  const stored = useMemo(() => decodeStoredPosition(raw), [raw]);
  const [attempt, setAttempt] = useState<Attempt>(IDLE);
  // Une réponse arrivée après une demande plus récente est ignorée.
  const generation = useRef(0);

  const position: LatLng | null =
    attempt.position ?? (stored ? { latitude: stored.latitude, longitude: stored.longitude } : null);
  // Une position est déjà connue : le visiteur demande à l'ACTUALISER, il faut une mesure neuve (sinon le navigateur rend la
  // même pendant cinq minutes et le bouton semble ne rien faire).
  const refreshing = position !== null;

  const locate = useCallback(() => {
    const mine = ++generation.current;
    setAttempt({ phase: 'locating', position: null });
    void requestPosition(undefined, undefined, refreshing ? REFRESH_OPTIONS : GEOLOCATION_OPTIONS).then((outcome) => {
      if (mine !== generation.current) return;
      if (outcome.status === 'granted') {
        saveStoredPosition(outcome.position);
        setAttempt({ phase: 'ready', position: outcome.position });
      } else {
        setAttempt({ phase: outcome.status, position: null });
      }
    });
  }, [refreshing]);

  const forget = useCallback(() => {
    generation.current++;
    clearStoredPosition();
    setAttempt(IDLE);
  }, []);

  const phase: GeolocationPhase =
    attempt.phase !== 'idle' ? attempt.phase : stored ? 'ready' : 'idle';
  // Mesure fraîche : pas de date de mémorisation à montrer.
  const source = position === null ? null : attempt.position ? 'device' : 'saved';

  return {
    phase,
    position,
    savedAt: source === 'saved' && stored ? stored.savedAt : null,
    source,
    locate,
    forget,
  };
}
