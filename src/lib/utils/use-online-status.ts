'use client';

import { useSyncExternalStore } from 'react';

function subscribe(notify: () => void) {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
}

/**
 * Le navigateur se croit-il connecté à Internet ? Vrai pendant le rendu serveur et le tout premier rendu du navigateur (aucun
 * message « hors connexion » à tort), puis la valeur réelle, mise à jour quand la connexion revient ou disparaît.
 *
 * Indication seulement : `navigator.onLine` vaut « vrai » dès qu'une interface réseau existe, même sans accès à Internet. C'est
 * pourquoi un échec réseau réel (requête qui n'aboutit pas) reste la source de vérité ; ce hook sert à CHOISIR le message (« vous
 * êtes hors connexion ») et à relancer une recherche au retour du réseau. Le bandeau d'absence de connexion sur toutes les pages et
 * la page hors connexion viendront avec l'application installable (prompt 25).
 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}
