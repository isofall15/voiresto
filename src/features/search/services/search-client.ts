import {
  SEARCH_PAGE_SIZE,
  type SearchErrorCode,
  type SearchPageView,
  type SearchResultView,
} from '../types/search';

/**
 * Lecteur de l'API de recherche pour le NAVIGATEUR : requête avec délai, réponse relue par des vérifications écrites à la main (le
 * navigateur n'embarque pas Zod). Une réponse qui n'a pas exactement la forme attendue est une erreur, jamais affichée à moitié.
 */

const REQUEST_TIMEOUT_MS = 15_000;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseResult(value: unknown): SearchResultView | null {
  if (!isObject(value)) return null;
  const { id, slug, name, thumbnailUrl, distanceMeters, phoneCountryCode, phoneNumber } = value;
  if (typeof id !== 'string' || typeof slug !== 'string' || typeof name !== 'string') return null;
  if (typeof phoneCountryCode !== 'string' || typeof phoneNumber !== 'string') return null;
  if (thumbnailUrl !== null && typeof thumbnailUrl !== 'string') return null;
  if (distanceMeters !== null && (typeof distanceMeters !== 'number' || !Number.isFinite(distanceMeters))) {
    return null;
  }
  // Une adresse d'image n'est acceptée que si elle commence par « https:// » (ou « http:// » en local) : jamais « javascript: ».
  if (typeof thumbnailUrl === 'string' && !/^https?:\/\//i.test(thumbnailUrl)) return null;
  const sponsored = value.sponsored === true ? { sponsored: true as const } : {};
  return { id, slug, name, thumbnailUrl, distanceMeters, phoneCountryCode, phoneNumber, ...sponsored };
}

/** Page de résultats lue dans le JSON de l'API ; nulle si la forme est inattendue. Au plus dix résultats, quoi que dise le serveur. */
export function parseSearchPage(json: unknown): SearchPageView | null {
  if (!isObject(json) || !Array.isArray(json.results)) return null;
  const results: SearchResultView[] = [];
  for (const item of json.results.slice(0, SEARCH_PAGE_SIZE)) {
    const parsed = parseResult(item);
    if (!parsed) return null;
    results.push(parsed);
  }
  const nextCursor = json.nextCursor;
  if (nextCursor !== null && typeof nextCursor !== 'string') return null;

  const approximate = json.approximate;
  if (approximate === undefined) return { results, nextCursor };
  if (!isObject(approximate) || (approximate.city !== null && typeof approximate.city !== 'string')) return null;
  return { results, nextCursor, approximate: { city: approximate.city } };
}

/** Erreur de lecture : un code que l'interface sait expliquer. */
export class SearchRequestError extends Error {
  readonly code: SearchErrorCode;

  constructor(code: SearchErrorCode) {
    super(code);
    this.name = 'SearchRequestError';
    this.code = code;
  }
}

function codeForStatus(status: number): SearchErrorCode {
  if (status === 429) return 'RATE_LIMITED';
  if (status === 422) return 'VALIDATION';
  if (status === 404) return 'NOT_FOUND';
  return 'INTERNAL';
}

/** Lit une page de résultats. `query` : paramètres déjà construits (voir `buildSearchQuery`). */
export async function fetchSearchPage(
  query: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<SearchPageView> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS);
  const onAbort = () => timeout.abort();
  signal.addEventListener('abort', onAbort);

  try {
    const response = await fetcher(`/api/search?${query}`, {
      signal: timeout.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new SearchRequestError(codeForStatus(response.status));
    const page = parseSearchPage(await response.json());
    if (!page) throw new SearchRequestError('INTERNAL');
    return page;
  } catch (error) {
    if (error instanceof SearchRequestError) throw error;
    // Abandon voulu (nouvelle recherche, page quittée) : remonté tel quel pour être ignoré.
    if (signal.aborted) throw error;
    throw new SearchRequestError('NETWORK');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}
