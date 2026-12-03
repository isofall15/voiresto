import type { SupabaseClient } from '@supabase/supabase-js';

export const USAGE: string;

export class Refusal extends Error {}

export function promoteFirstSuperadmin(
  client: SupabaseClient,
  email: string,
): Promise<'promoted' | 'already'>;

export function resetSecondFactor(client: SupabaseClient, email: string): Promise<number>;

export function readTarget(
  environment: Readonly<Record<string, string | undefined>>,
  confirm: string | undefined,
): { url: string; key: string; host: string };

export function main(
  argv?: string[],
  environment?: Readonly<Record<string, string | undefined>>,
): Promise<number>;
