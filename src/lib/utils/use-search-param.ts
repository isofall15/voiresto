'use client';

import { useSyncExternalStore } from 'react';

const subscribe = (notify: () => void) => {
  window.addEventListener('popstate', notify);
  return () => window.removeEventListener('popstate', notify);
};

/**
 * Valeur d'un paramètre de l'adresse de la page, lue dans le NAVIGATEUR : nulle pendant le rendu serveur et le tout premier
 * rendu du navigateur, puis la vraie valeur. Sert aux pages STATIQUES (la page de connexion), qui ne peuvent pas lire
 * `searchParams` côté serveur sans devenir dynamiques. Une valeur non fiable : la lire n'autorise rien, le serveur la
 * revalide toujours (par exemple `returnTo`, liste blanche de src/lib/security/return-to.ts).
 */
export function useSearchParam(name: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(window.location.search).get(name),
    () => null,
  );
}
