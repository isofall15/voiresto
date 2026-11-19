// Types du script scripts/write-local-env.mjs, pour les tests écrits en TypeScript.
export function buildLocalEnv(
  status: Record<string, string | undefined>,
  random?: () => string,
): Record<string, string>;
export function formatEnvFile(variables: Record<string, string>): string;
export function main(argv?: string[]): number;
