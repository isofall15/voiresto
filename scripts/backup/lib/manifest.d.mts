// Types de scripts/backup/lib/manifest.mjs, pour les tests écrits en TypeScript.
export const MANIFEST_FORMAT: number;
export type RowCounts = Record<string, number>;
export type ManifestFile = { name: string; bytes: number; sha256: string };
export type Manifest = {
  format: number;
  createdAt: string;
  source: Record<string, unknown>;
  files: ManifestFile[];
  rows: RowCounts;
  totalRows: number;
};
export class CopyRowCounter {
  feed(line: string): void;
  get isOpen(): boolean;
  result(): RowCounts;
}
export function countCopyRows(text: string): RowCounts;
export function countCopyRowsInFile(path: string): Promise<RowCounts>;
export function sha256File(path: string): Promise<string>;
export function sha256Hex(value: string | Uint8Array): string;
export function buildManifest(input: {
  createdAt: Date;
  files: ManifestFile[];
  rows: RowCounts;
  source?: Record<string, unknown>;
}): Manifest;
export function parseManifest(text: string): Manifest;
export function diffRowCounts(
  expected: RowCounts,
  actual: RowCounts,
): { table: string; expected: number; actual: number | null }[];
