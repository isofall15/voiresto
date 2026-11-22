// Types de scripts/geo/generate-db-test.mjs, pour les tests écrits en TypeScript.
import type { GeoDataset } from './check-quality.mjs';

export const DB_TEST_FILE: string;
export function readDatasets(): GeoDataset[];
export function expectedLevels(dataset: GeoDataset): string;
export function expectedCounts(dataset: GeoDataset): string;
export function generateDbTest(datasets: GeoDataset[]): string;
