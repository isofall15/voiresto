import 'server-only';
import { z } from 'zod';
import type { DbClient } from '@/lib/security/identity';
import type { Database } from '@/lib/supabase/database.types';
import { dayStart, nextDayStart } from '../../schemas/list-params';
import { SUBSCRIPTIONS_PAGE_SIZE, type SubscriptionFilters } from '../schemas/subscription-filters';

export type AdminSubscription = {
  id: string;
  status: Database['public']['Enums']['subscription_status'];
  restaurant_id: string;
  amount_minor: number | null;
  currency_code: string | null;
  started_at: string | null;
  expires_at: string | null;
  last_payment_at: string | null;
  currencies: { decimals: number } | null;
  /** Nul pour qui n'a aucun droit sur les restaurants (la RLS masque la fiche). */
  restaurants: { name: string } | null;
};

export const SUBSCRIPTION_COLUMNS =
  'id, status, restaurant_id, amount_minor, currency_code, started_at, expires_at, last_payment_at, currencies(decimals), restaurants(name)';

const OUT_OF_RANGE = 'PGRST103';

/** Applique les filtres validés (liste et export) ; l'échéance la plus proche d'abord. */
export function subscriptionQuery(supabase: DbClient, filters: SubscriptionFilters, options: { count: boolean }) {
  let query = supabase.from('subscriptions').select(SUBSCRIPTION_COLUMNS, options.count ? { count: 'exact' } : {});
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.from) query = query.gte('expires_at', dayStart(filters.from));
  if (filters.to) query = query.lt('expires_at', nextDayStart(filters.to));
  return query.order('expires_at', { ascending: true, nullsFirst: false }).order('id', { ascending: true });
}

export async function listAdminSubscriptions(
  supabase: DbClient,
  filters: SubscriptionFilters,
): Promise<{ items: AdminSubscription[]; total: number; page: number; pageCount: number }> {
  const start = (filters.page - 1) * SUBSCRIPTIONS_PAGE_SIZE;
  const { data, error, count } = await subscriptionQuery(supabase, filters, { count: true }).range(
    start,
    start + SUBSCRIPTIONS_PAGE_SIZE - 1,
  );
  if (error) {
    if (error.code === OUT_OF_RANGE && filters.page > 1) {
      return listAdminSubscriptions(supabase, { ...filters, page: 1 });
    }
    throw new Error(`Liste des abonnements impossible (code ${error.code})`);
  }
  const total = count ?? 0;
  return {
    items: (data ?? []) as unknown as AdminSubscription[],
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / SUBSCRIPTIONS_PAGE_SIZE)),
  };
}

export async function getAdminSubscription(supabase: DbClient, id: string): Promise<AdminSubscription | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const { data, error } = await supabase.from('subscriptions').select(SUBSCRIPTION_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw new Error(`Fiche de l'abonnement illisible (code ${error.code})`);
  return (data as unknown as AdminSubscription | null) ?? null;
}
