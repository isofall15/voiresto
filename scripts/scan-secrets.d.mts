// Types du script scripts/scan-secrets.mjs, pour les tests écrits en TypeScript.
export type Finding = { where: string; file: string; line?: number; kind: string };
export const PATTERNS: { name: string; re: RegExp; allowValue?: RegExp }[];
export function scanLine(line: string): string[];
export function scanWorktree(cwd: string): Finding[];
export function scanHistory(cwd: string): Finding[];
export function main(argv?: string[], cwd?: string): number;
