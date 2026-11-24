// Types de l'accès à la base LOCALE des scripts de performance (scripts/perf/lib/local-database.mjs).
export const root: string;
export function projectId(config?: string): string;
export function containerName(id?: string): string;
export type SqlResult = { status: number; stdout: string; stderr: string };
export type SqlOptions = { user?: string; variables?: Record<string, string | number>; quiet?: boolean };
export function runSql(sql: string, options?: SqlOptions): SqlResult;
export function mustRunSql(sql: string, options?: SqlOptions): SqlResult;
export function execInContainer(command: string, args?: string[], options?: { input?: string }): SqlResult;
export function isDatabaseRunning(): boolean;
