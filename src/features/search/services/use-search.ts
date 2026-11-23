'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SearchErrorCode, SearchResultView } from '../types/search';
import { fetchSearchPage, SearchRequestError } from './search-client';
import { withCursor } from './search-query';

/**
 * Résultats d'une recherche, page après page (bouton « Voir plus » : les dix suivants, avec le curseur du serveur).
 *
 * `query` : paramètres de la première page (voir `buildSearchQuery`), ou nul quand il n'y a rien à chercher. Quand `query` change, la
 * recherche précédente est abandonnée (requête annulée) et une nouvelle commence. L'état est rattaché à la requête qui l'a produit :
 * tant que la réponse de la requête COURANTE n'est pas arrivée, l'état est « chargement » (rien de périmé n'est affiché).
 */
export type SearchState = {
  /** `idle` : rien à chercher ; `loading` : première page en cours ; `ready` : résultats (éventuellement vides) ; `error`. */
  status: 'idle' | 'loading' | 'ready' | 'error';
  results: SearchResultView[];
  /** Vrai s'il reste des résultats à charger (le serveur a donné un curseur). */
  hasMore: boolean;
  /** Chargement de la page suivante : `loading` ou `error` (la liste déjà affichée est conservée). */
  more: 'idle' | 'loading' | 'error';
  error: SearchErrorCode | null;
  /** Localisation approximative : ville déduite de la connexion (peut être nulle) ; indéfini pour une recherche ordinaire. */
  approximate: { city: string | null } | null;
};

type Stored = {
  key: string;
  results: SearchResultView[];
  nextCursor: string | null;
  approximate: { city: string | null } | null;
  error: SearchErrorCode | null;
  more: 'idle' | 'loading' | 'error';
};

function errorCodeOf(error: unknown): SearchErrorCode {
  return error instanceof SearchRequestError ? error.code : 'NETWORK';
}

export function useSearch(query: string | null): SearchState & { loadMore: () => void; retry: () => void } {
  const [stored, setStored] = useState<Stored | null>(null);
  // Compteur de reprises : relancer la MÊME requête après une erreur.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (query === null) return;
    const controller = new AbortController();
    fetchSearchPage(query, controller.signal)
      .then((page) => {
        setStored({
          key: query,
          results: page.results,
          nextCursor: page.nextCursor,
          approximate: page.approximate ?? null,
          error: null,
          more: 'idle',
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setStored({
          key: query,
          results: [],
          nextCursor: null,
          approximate: null,
          error: errorCodeOf(error),
          more: 'idle',
        });
      });
    return () => controller.abort();
  }, [query, attempt]);

  const current = query !== null && stored?.key === query ? stored : null;

  const loadMore = useCallback(() => {
    if (query === null || !current?.nextCursor || current.more === 'loading') return;
    const cursor = current.nextCursor;
    setStored((state) => (state && state.key === query ? { ...state, more: 'loading' } : state));
    // Pas d'annulation ici : le bouton est inactif pendant le chargement ; un changement de recherche rend la réponse caduque (clé).
    fetchSearchPage(withCursor(query, cursor), new AbortController().signal)
      .then((page) => {
        setStored((state) =>
          state && state.key === query
            ? {
                ...state,
                results: [...state.results, ...page.results],
                nextCursor: page.nextCursor,
                more: 'idle',
              }
            : state,
        );
      })
      .catch(() => {
        setStored((state) => (state && state.key === query ? { ...state, more: 'error' } : state));
      });
  }, [query, current]);

  const retry = useCallback(() => {
    setStored(null);
    setAttempt((value) => value + 1);
  }, []);

  if (query === null) {
    return { status: 'idle', results: [], hasMore: false, more: 'idle', error: null, approximate: null, loadMore, retry };
  }
  if (current === null) {
    return { status: 'loading', results: [], hasMore: false, more: 'idle', error: null, approximate: null, loadMore, retry };
  }
  return {
    status: current.error ? 'error' : 'ready',
    results: current.results,
    hasMore: current.nextCursor !== null,
    more: current.more,
    error: current.error,
    approximate: current.approximate,
    loadMore,
    retry,
  };
}
