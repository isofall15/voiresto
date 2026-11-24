// Types de la mesure sous charge concurrente (scripts/perf/measure-concurrency.mjs), pour les tests écrits en TypeScript.
export type WorkloadItem = { name: string; weight: number; sql: string };
export const WORKLOAD: WorkloadItem[];
export type LatencySummary = { count: number; p50: number; p95: number; p99: number; max: number };
export function percentile(sorted: number[], fraction: number): number;
export function summarize(values: number[]): LatencySummary;
export function parseLog(text: string): Map<number, number[]>;
export function parseSummary(stdout: string): { tps: number; failed: number };
export function clientsOption(argv: string[], fallback?: number[]): number[];
export function main(argv?: string[]): number;
export function workloadOption(argv: string[]): WorkloadItem[];
