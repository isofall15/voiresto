import { SAVED_META_NAME } from './cache-rules';

/**
 * La page ouverte est-elle une copie enregistrée ? Le service worker l'inscrit dans la page servie depuis le cache. La marque
 * ne vaut que pour l'adresse ouverte : une page chargée ensuite par navigation interne vient du réseau.
 */
let documentMark: { path: string; savedAt: string } | null | undefined;

/** Date de la copie enregistrée (chaîne vide si inconnue), ou `null` si la page vient du réseau. */
export function savedMarkFor(pathname: string): string | null {
  if (documentMark === undefined) {
    const content = document.querySelector(`meta[name="${SAVED_META_NAME}"]`)?.getAttribute('content');
    documentMark = content === undefined || content === null ? null : { path: pathname, savedAt: content };
  }
  return documentMark && documentMark.path === pathname ? documentMark.savedAt : null;
}

/** Réservé aux tests : oublie la marque lue. */
export function resetSavedMark(): void {
  documentMark = undefined;
}
