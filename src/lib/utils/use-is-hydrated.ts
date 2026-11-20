'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => undefined;

/**
 * Vrai une fois la page « hydratée » (le JavaScript de React a pris la main), faux pendant le rendu serveur et le tout
 * premier rendu du navigateur. Sert à garder inactif un bouton d'envoi tant que le formulaire ne peut pas encore être
 * traité par son code : un envoi natif du navigateur (avant l'hydratation, sur un réseau lent) enverrait la saisie, mot de
 * passe compris, sans passer par l'action serveur.
 */
export function useIsHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
