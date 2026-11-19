// Types du garde-fou d'environnement (scripts/assert-safe-env.mjs), pour les tests écrits en TypeScript.
export const ENV_FILES: string[];
export function collectEnvironment(
  cwd?: string,
  base?: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined>;
export function main(
  argv?: string[],
  cwd?: string,
  base?: Readonly<Record<string, string | undefined>>,
): number;
