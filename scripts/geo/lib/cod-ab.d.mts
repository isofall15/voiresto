// Types de scripts/geo/lib/cod-ab.mjs, pour les tests écrits en TypeScript.
export type CodAbUnit = {
  level: string;
  code: string;
  parent: string | null;
  name: string;
  translations: Record<string, string>;
  lat: number;
  lon: number;
};
export function parseCodAb(
  sheets: Record<string, string[][]>,
  options: { iso3: string; levels: { sourceLevel: number; code: string }[] },
): { units: CodAbUnit[]; versions: string[]; validOn: string[] };
