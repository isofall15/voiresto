// Types de scripts/backup/lib/exec.mjs, pour les tests écrits en TypeScript.
export type ExecResult = { status: number; stdout: string; stderr: string };
export function execute(
  command: string,
  args: string[],
  options?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    stdinFile?: string;
    secrets?: (string | undefined)[];
  },
): ExecResult;
export function tail(text: string, lines?: number): string;
export function stepFailure(step: string, result: ExecResult): Error;
