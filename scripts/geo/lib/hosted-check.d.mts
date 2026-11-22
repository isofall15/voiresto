// Types de scripts/geo/lib/hosted-check.mjs, pour les tests écrits en TypeScript.
type DatasetForCheck = { iso2: string; levels: unknown[]; units: { active?: boolean }[] };

export function hostedCheckQuery(datasets: DatasetForCheck[]): string;
export function hostedCheckFile(datasets: DatasetForCheck[]): string;
