// Types de scripts/backup/restore-photos.mjs, pour les tests écrits en TypeScript.
import type { StorageConfig } from './lib/photos.mjs';

export function restorePhotos(input: {
  archive: string;
  identityFile: string;
  storage: StorageConfig;
  confirmRef?: string | undefined;
  allowProduction?: boolean;
  env?: Readonly<Record<string, string | undefined>>;
  workRoot?: string;
}): Promise<{ buckets: number; files: number; totalBytes: number; durationMs: number; kind: string }>;
