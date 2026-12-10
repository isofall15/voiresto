// Types de scripts/backup/restore.mjs, pour les tests écrits en TypeScript.
export function buildPrelude(tables: string[]): string;
export function restoreBackup(input: {
  archive: string;
  identityFile: string;
  url: string;
  confirmRef?: string | undefined;
  allowProduction?: boolean;
  env?: Readonly<Record<string, string | undefined>>;
  workRoot?: string;
}): Promise<{ tables: number; totalRows: number; durationMs: number; kind: string }>;
