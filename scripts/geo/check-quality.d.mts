// Types de scripts/geo/check-quality.mjs, pour les tests écrits en TypeScript.
export type GeoDatasetLevel = {
  depth: number;
  code: string;
  labels: Record<string, string>;
  hierarchyLevel: string | null;
  isRequired: boolean;
  expectedCount: number | null;
  coverage?: string;
};
export type GeoDatasetUnit = {
  level: string;
  code: string;
  parent: string | null;
  name: string;
  translations: Record<string, string>;
  /** Centre de l'unité ; `null` (avec `lon`) quand la source n'en publie pas (Gabon, RDC, Rwanda, Tanzanie). */
  lat: number | null;
  lon: number | null;
  /** Faux : unité masquée (jamais proposée dans les listes) ; `hiddenReason` dit pourquoi. */
  active?: boolean;
  hiddenReason?: string;
};
export type GeoDatasetSource = {
  kind: string;
  name: string;
  publisher: string;
  datasetPage: string;
  downloadUrl: string;
  file: string;
  sha256: string;
  licence: string;
  licenceName: string;
  licenceUrl: string;
  version: string;
  validOn: string;
  retrievedOn: string;
  notes?: string;
};
export type GeoDataset = {
  iso2: string;
  iso3: string;
  source: GeoDatasetSource;
  levels: GeoDatasetLevel[];
  units: GeoDatasetUnit[];
};
export type GeoBounds = { west: number; south: number; east: number; north: number };
export type QualityProblem = { code: string; message: string };

export const BOUNDS_MARGIN_DEGREES: number;
export function checkDataset(
  dataset: { levels: GeoDatasetLevel[]; units: GeoDatasetUnit[]; iso2?: string },
  options?: { bounds?: GeoBounds },
): QualityProblem[];
export function readDataset(iso2: string): GeoDataset;
export function readCountryBounds(): {
  source: Record<string, string>;
  countries: Record<string, GeoBounds>;
} | null;
export function main(): number;
