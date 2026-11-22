// Types de scripts/geo/crosscheck-counts.mjs, pour les tests écrits en TypeScript.
export function fetchLevel(
  iso3: string,
  depth: number,
  fetcher?: typeof fetch,
): Promise<{ count: number; year: string; licence: string; source: string } | null>;
