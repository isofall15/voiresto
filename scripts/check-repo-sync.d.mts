// Types du script scripts/check-repo-sync.mjs, pour les tests écrits en TypeScript.
export const LOCAL_ONLY: string[];
export function inspectRepository(cwd: string, remote?: string): { synced: boolean; problems: string[] };
export function main(cwd?: string, log?: (message: string) => void): number;
