// Types de scripts/backup/photos.mjs, pour les tests écrits en TypeScript.
import type { StorageConfig } from './lib/photos.mjs';

export function createPhotosBackup(input: {
  storage: StorageConfig;
  recipient: string | undefined;
  outDir: string;
  likeFile?: string | undefined;
  now?: Date;
  source?: Record<string, unknown>;
}): Promise<{ file: string; name: string; bytes: number; sha256: string; buckets: number; files: number; totalBytes: number }>;
