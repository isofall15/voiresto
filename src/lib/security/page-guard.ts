import 'server-only';
import { headers } from 'next/headers';
import { redirect } from '@/i18n/navigation';
import type { Locale } from '@/i18n/config';
import { UnauthenticatedError } from './errors';
import { requireUser, type AuthContext } from './guards';
import { PATHNAME_HEADER } from './headers';
import { isAllowedReturnTo } from './return-to';

/**
 * Garde d'un gabarit ou d'une page PRIVÉE : authentifie l'appelant (`requireUser`, qui refuse aussi une session expirée) et,
 * sans session valable, redirige vers la page de connexion de sa langue avec l'adresse de retour (`returnTo`, revalidée par
 * la liste blanche) et `reason=expired`. Toute autre erreur (compte suspendu, lecture impossible) remonte à la page d'erreur :
 * l'accès n'est jamais accordé par défaut.
 *
 * `reason=expired` est joint à TOUTE redirection de la garde, pas seulement à une expiration. Le proxy, qui a laissé passer la
 * requête, croit cette session valable ; sans ce motif il redirigerait la page de connexion vers le tableau de bord, qui
 * renverrait vers la connexion : une boucle de redirections. Avec lui, le proxy FERME la session (src/proxy.ts, guardAuthPage).
 *
 * Le proxy redirige déjà un visiteur sans cookie de session ; cette garde est la PROTECTION : elle s'exécute même si le proxy
 * est contourné ou mal réglé, et c'est elle qui voit les cas que le proxy ne voit pas (session expirée selon le rôle).
 * Elle doit être appelée par le gabarit ET par chaque page : un gabarit n'est pas rendu à chaque navigation dans l'espace.
 */
export async function requireUserOrRedirect(locale: Locale): Promise<AuthContext> {
  try {
    return await requireUser();
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      const pathname = (await headers()).get(PATHNAME_HEADER);
      const query: Record<string, string> = {};
      if (isAllowedReturnTo(pathname)) query.returnTo = pathname;
      query.reason = 'expired';
      redirect({ href: { pathname: '/login', query }, locale });
    }
    throw error;
  }
}
