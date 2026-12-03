import 'server-only';
import { cookies } from 'next/headers';
import { serverEnv } from '@/lib/env/server';
import { first, SEARCH_FLAG, type SearchParams } from '../schemas/list-params';

/**
 * Texte tapé dans une recherche de l'administration (nom ou adresse e-mail). Il ne va JAMAIS dans l'adresse de la page, qui
 * finit dans l'historique du navigateur et dans les journaux de l'hébergeur : le formulaire l'envoie au serveur, qui le garde
 * dans un cookie « httpOnly » de courte durée. L'adresse porte seulement le témoin « s=1 », qui dit de l'appliquer : le lien
 * de la rubrique, sans témoin, montre toujours la liste entière.
 */
const COOKIE_NAMES = {
  users: 'nearesto-admin-users-search',
  audit: 'nearesto-admin-audit-search',
  restaurants: 'nearesto-admin-restaurants-search',
  payments: 'nearesto-admin-payments-search',
} as const;

export type SearchScope = keyof typeof COOKIE_NAMES;

/** Durée de conservation : celle de l'inactivité permise à un administrateur. */
export const SEARCH_MEMORY_SECONDS = 30 * 60;

export async function rememberSearch(scope: SearchScope, text: string | undefined): Promise<void> {
  const store = await cookies();
  if (!text) {
    store.delete(COOKIE_NAMES[scope]);
    return;
  }
  store.set(COOKIE_NAMES[scope], text, {
    httpOnly: true,
    sameSite: 'lax',
    secure: serverEnv.APP_ENV !== 'local',
    path: '/',
    maxAge: SEARCH_MEMORY_SECONDS,
  });
}

/** Texte à appliquer à la page demandée : vide sans le témoin. La valeur relue est validée comme toute saisie. */
export async function recallSearch(scope: SearchScope, params: SearchParams): Promise<string> {
  if (first(params, SEARCH_FLAG) !== '1') return '';
  return (await cookies()).get(COOKIE_NAMES[scope])?.value ?? '';
}
