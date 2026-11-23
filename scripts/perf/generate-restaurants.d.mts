// Types du générateur de restaurants synthétiques (scripts/perf/generate-restaurants.mjs), pour les tests écrits en TypeScript.
export const PERF_OWNER_ID: string;
export function numberOption(argv: string[], name: string, fallback: number): number;
export function batches(count: number, size: number): [number, number][];
export type FreeIndex = { name: string; definition: string };
export function dropFreeIndexes(): FreeIndex[];
export function recreateIndexes(indexes: FreeIndex[]): void;
export function main(argv?: string[]): number;
