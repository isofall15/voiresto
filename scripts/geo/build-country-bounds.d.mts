// Types de scripts/geo/build-country-bounds.mjs, pour les tests écrits en TypeScript.
import type { GeoBounds } from './check-quality.mjs';

export function readCountryCodes(seedText: string): { iso2: string; iso3: string }[];
export function boundingBox(geometry: { type: string; coordinates: unknown }): GeoBounds;
export function boundsForCountries(
  geojson: {
    features: {
      properties: Record<string, string>;
      geometry: { type: string; coordinates: unknown };
    }[];
  },
  countries: { iso2: string; iso3: string }[],
): Record<string, GeoBounds>;
export function generateBoundsSeed(
  countries: { iso2: string; iso3: string }[],
  bounds: Record<string, GeoBounds>,
  source: Record<string, string>,
): string;
