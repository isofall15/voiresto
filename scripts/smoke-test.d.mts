// Types du script scripts/smoke-test.mjs, pour les tests écrits en TypeScript.
export type SmokeResult = { name: string; ok: boolean; detail?: string };
export type SmokeReport = { ok: boolean; results: SmokeResult[] };
export type SmokeFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
export type SmokeOptions = {
  baseUrl: string;
  fetchImpl?: SmokeFetch;
  requireHsts?: boolean;
  checkHttpRedirect?: boolean;
  forbiddenHosts?: string[];
  bypassToken?: string;
  timeoutMs?: number;
};
export function findClientSecrets(text: string): string[];
export function headerProblems(
  headers: Headers,
  options: { requireHsts: boolean; secureCookies: boolean },
): string[];
export function runSmokeTest(options: SmokeOptions): Promise<SmokeReport>;
export function main(
  argv?: string[],
  options?: { log?: (line: string) => void; env?: Record<string, string | undefined>; fetchImpl?: SmokeFetch },
): Promise<number>;
