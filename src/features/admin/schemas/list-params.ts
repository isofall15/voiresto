import { z } from 'zod';

/**
 * Paramètres d'adresse des listes de l'administration (filtres et page). Ils viennent du navigateur : une valeur absente ou
 * invalide est IGNORÉE (jamais d'erreur ni de valeur recopiée telle quelle dans une requête).
 */
export type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

/** Première valeur d'un paramètre répété. */
export function first(params: SearchParams, name: string): string {
  const value = params[name];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

/** Valeur acceptée par le schéma, sinon indéfinie. */
export function lenient<T>(schema: z.ZodType<T>, value: string): T | undefined {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Date « AAAA-MM-JJ » réelle. */
export const isoDay = z.iso.date();

/** Numéro de page : de 1 à 100 000 ; toute autre valeur donne la première page. */
export function pageNumber(params: SearchParams): number {
  return lenient(z.coerce.number().int().min(1).max(100_000), first(params, 'page')) ?? 1;
}

/** Début (inclus) du jour demandé, en temps universel. */
export function dayStart(day: string): string {
  return `${day}T00:00:00.000Z`;
}

/** Début du jour suivant (borne exclue) : le jour demandé est compris en entier. */
export function nextDayStart(day: string): string {
  return new Date(Date.parse(dayStart(day)) + 24 * 60 * 60 * 1000).toISOString();
}

/** Témoin d'adresse : « appliquer le texte tapé » (le texte lui-même n'est jamais dans l'adresse, voir search-memory.ts). */
export const SEARCH_FLAG = 's';

/** Filtres non vides, pour reconstruire les liens de pagination ; `searched` ajoute le témoin de la recherche tapée. */
export function queryOf(
  filters: Record<string, string | undefined>,
  searched = false,
): Record<string, string> {
  const query = Object.fromEntries(
    Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
  return searched ? { ...query, [SEARCH_FLAG]: '1' } : query;
}

/** Champs attendus d'un formulaire envoyé au serveur ; tout autre champ (dont ceux de Next.js) est ignoré. */
export function formFields<TName extends string>(
  data: FormData,
  names: readonly TName[],
): Record<TName, string> {
  return Object.fromEntries(
    names.map((name) => {
      const value = data.get(name);
      return [name, typeof value === 'string' ? value : ''];
    }),
  ) as Record<TName, string>;
}
