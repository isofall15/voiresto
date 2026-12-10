// Types de scripts/backup/lib/database.mjs, pour les tests écrits en TypeScript.
export type DatabaseTarget = { url?: string | undefined; local?: boolean };
export const DATA_SCHEMAS: string[];
export const EXCLUDED_TABLES: string[];
export const FALLBACK_PSQL_IMAGE: string;
export function localDatabasePort(): number;
export function localDatabaseUrl(): string;
export function dumpSchema(target: DatabaseTarget, file: string): void;
export function dumpData(target: DatabaseTarget, file: string): void;
export function parseQueryOutput(stdout: string, step: string): Record<string, unknown>[];
export function queryRows(target: DatabaseTarget, sql: string, step?: string): Record<string, unknown>[];
export function appliedMigrations(target: DatabaseTarget): string[];
export function countQuery(tables: string[]): string;
export function countRows(target: DatabaseTarget, tables: string[]): Record<string, number>;
export function psqlImage(): string;
export function urlForContainer(url: string): string;
export function runSqlFile(target: { url: string }, file: string): void;
export function pgDumpArgs(kind: 'data' | 'schema'): string[];
