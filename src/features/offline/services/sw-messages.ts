/** Messages échangés entre la page et le service worker (src/app/sw.ts). */
export type ServiceWorkerMessage =
  /** La personne a demandé la mise à jour : la nouvelle version prend la main. */
  | { type: 'SKIP_WAITING' }
  /**
   * Garder la page publique d'un restaurant qui vient d'être consultée, et ses photos déjà affichées. Nécessaire à la toute
   * première visite (page chargée avant que le service worker soit aux commandes) et après une navigation interne.
   */
  | { type: 'CACHE_PAGE'; url: string; photos: string[] };
