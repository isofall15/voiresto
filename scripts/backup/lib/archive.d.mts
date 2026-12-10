// Types de scripts/backup/lib/archive.mjs, pour les tests écrits en TypeScript.
export const SCHEMA_FILE: string;
export const DATA_FILE: string;
export const MIGRATIONS_FILE: string;
export const MANIFEST_FILE: string;
export const ARCHIVE_MEMBERS: string[];
export function createArchive(workDir: string, archiveName?: string): void;
export function listArchive(workDir: string, archiveName?: string): string[];
export function extractArchive(workDir: string, archiveName?: string): void;
