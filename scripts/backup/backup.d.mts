// Types de scripts/backup/backup.mjs, pour les tests écrits en TypeScript.
export function createBackup(input: {
  target: { url?: string | undefined; local?: boolean };
  recipient: string;
  outDir: string;
  now?: Date;
  source?: Record<string, unknown>;
  minimumRows?: number;
}): Promise<{
  file: string;
  name: string;
  bytes: number;
  sha256: string;
  tables: number;
  totalRows: number;
}>;
