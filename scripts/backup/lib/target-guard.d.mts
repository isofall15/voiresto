// Types de scripts/backup/lib/target-guard.mjs, pour les tests écrits en TypeScript.
export const KNOWN_PRODUCTION_REFS: readonly string[];
export function projectRefOf(url: string): string | null;
export function productionRefs(env?: Readonly<Record<string, string | undefined>>): Set<string>;
export type RestoreTargetDecision =
  | { ok: true; kind: 'local' | 'hosted' | 'production'; ref: string | null }
  | { ok: false; reason: string };
export function checkRestoreTarget(input: {
  url: string;
  confirmRef?: string | undefined;
  allowProduction?: boolean;
  env?: Readonly<Record<string, string | undefined>>;
}): RestoreTargetDecision;
