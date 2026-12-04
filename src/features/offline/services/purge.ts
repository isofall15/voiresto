import { IMAGES_CACHE, PAGES_CACHE } from './cache-rules';
import { clearRecent } from './recent-store';

/**
 * Efface ce que le navigateur a gardé des consultations : liste des restaurants, pages et photos. Appelé à la déconnexion
 * (prompt 25). Les fichiers de l'application (identiques pour tous) restent. N'échoue jamais : la déconnexion passe d'abord.
 */
export async function purgeLocalData(): Promise<void> {
  await Promise.allSettled([
    clearRecent(),
    ...(typeof caches === 'undefined' ? [] : [PAGES_CACHE, IMAGES_CACHE].map((name) => caches.delete(name))),
  ]);
}
