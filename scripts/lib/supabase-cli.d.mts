// Types de scripts/lib/supabase-cli.mjs, pour les tests écrits en TypeScript.
export type CliResult = { status: number | null; stdout: string; stderr: string };
export const root: string;
export function isTransientFailure(result: Partial<CliResult>): boolean;
export function withRetries(
  run: () => CliResult,
  options?: { retries?: number; delayMs?: number; sleep?: (milliseconds: number) => void },
): CliResult;
export function runSupabase(
  args: string[],
  options?: { retries?: number; delayMs?: number; sleep?: (milliseconds: number) => void },
): CliResult;
