// Types de scripts/geo/build.mjs, pour les tests écrits en TypeScript.
import type { GeoDataset } from './check-quality.mjs';

export function buildDataset(config: unknown, workbook: Buffer): GeoDataset;
export function formatDataset(dataset: GeoDataset): string;
