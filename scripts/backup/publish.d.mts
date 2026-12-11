// Types de scripts/backup/publish.mjs, pour les tests écrits en TypeScript.
import type { ExecResult } from './lib/exec.mjs';
import type { RetentionPolicy } from './lib/retention.mjs';

export type GhRunner = (args: string[]) => ExecResult;
export const MAX_DELETIONS: number;
export function ghRunner(token: string | undefined): GhRunner;
export function publishBackup(input: {
  file: string;
  repo: string | undefined;
  gh: GhRunner;
  notes?: string;
}): Promise<{ tag: string; bytes: number; sha256: string }>;
export function attachPhotos(input: {
  file: string;
  repo: string | undefined;
  gh: GhRunner;
}): Promise<{ tag: string; bytes: number; sha256: string }>;
export function listBackups(input: { repo: string | undefined; gh: GhRunner }): { id: string; date: Date }[];
export function rotateBackups(input: {
  repo: string | undefined;
  gh: GhRunner;
  policy?: RetentionPolicy;
  dryRun?: boolean;
  maxDeletions?: number;
}): { kept: number; deleted: string[] };
