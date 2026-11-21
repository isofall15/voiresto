'use client';

/**
 * Navigation COMPLÈTE du navigateur (rechargement de la page), à ne pas confondre avec la navigation interne de Next.js
 * (`useRouter().push`). Réservée aux deux moments où la session change :
 *  - après la connexion : la page privée est rendue avec la session qui vient de s'ouvrir, et le cache de navigation du
 *    navigateur repart de zéro ;
 *  - après la déconnexion : le cache de navigation, qui garde les pages déjà visitées, est VIDÉ ; le bouton « retour » ne peut
 *    plus ramener une page privée (celles-ci sont aussi servies avec `Cache-Control: no-store`, voir src/proxy.ts).
 *
 * `path` est toujours un chemin INTERNE : la destination d'une connexion est validée par le serveur (liste blanche,
 * src/lib/security/return-to.ts), les autres sont construites avec la langue de la page.
 */
export function hardNavigate(path: string): void {
  window.location.assign(path);
}
