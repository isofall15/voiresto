import 'server-only';
import { z } from 'zod';
import type { DbClient } from '@/lib/security/identity';
import type { Database } from '@/lib/supabase/database.types';
import { dayStart, nextDayStart } from '../../schemas/list-params';
import { PAYMENTS_PAGE_SIZE, type PaymentFilters } from '../schemas/payment-filters';

type PaymentStatus = Database['public']['Enums']['payment_status'];
type TransactionStatus = Database['public']['Enums']['transaction_status'];

export type AdminPayment = {
  id: string;
  internal_reference: string;
  provider_reference: string | null;
  provider_code: string;
  method: Database['public']['Enums']['payment_method'] | null;
  status: PaymentStatus;
  amount_minor: number;
  currency_code: string;
  initiated_at: string;
  confirmed_at: string | null;
  currencies: { decimals: number } | null;
};

export type AdminPaymentDetail = AdminPayment & {
  restaurant_id: string;
  failed_at: string | null;
  failure_code: string | null;
  covers_from: string | null;
  covers_to: string | null;
  restaurants: { name: string } | null;
  /** Journal des opérations, sans charge utile : rien de plus que nécessaire. */
  transactions: {
    id: string;
    type: Database['public']['Enums']['transaction_type'];
    status: TransactionStatus;
    amount_minor: number;
    occurred_at: string;
  }[];
  refunds: { id: string; status: TransactionStatus; amount_minor: number; reason: string | null; created_at: string }[];
};

export const PAYMENT_COLUMNS =
  'id, internal_reference, provider_reference, provider_code, method, status, amount_minor, currency_code, initiated_at, confirmed_at, currencies(decimals)';

const DETAIL_COLUMNS = `${PAYMENT_COLUMNS}, restaurant_id, failed_at, failure_code, covers_from, covers_to, restaurants(name)`;

const OUT_OF_RANGE = 'PGRST103';

/** Applique les filtres validés (liste et export) ; les plus récents d'abord. */
export function paymentQuery(supabase: DbClient, filters: PaymentFilters, options: { count: boolean }) {
  let query = supabase.from('payments').select(PAYMENT_COLUMNS, options.count ? { count: 'exact' } : {});
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.from) query = query.gte('initiated_at', dayStart(filters.from));
  if (filters.to) query = query.lt('initiated_at', nextDayStart(filters.to));
  if (filters.q) query = query.or(`internal_reference.ilike.*${filters.q}*,provider_reference.ilike.*${filters.q}*`);
  return query.order('initiated_at', { ascending: false }).order('id', { ascending: true });
}

export async function listAdminPayments(
  supabase: DbClient,
  filters: PaymentFilters,
): Promise<{ items: AdminPayment[]; total: number; page: number; pageCount: number }> {
  const start = (filters.page - 1) * PAYMENTS_PAGE_SIZE;
  const { data, error, count } = await paymentQuery(supabase, filters, { count: true }).range(
    start,
    start + PAYMENTS_PAGE_SIZE - 1,
  );
  if (error) {
    if (error.code === OUT_OF_RANGE && filters.page > 1) return listAdminPayments(supabase, { ...filters, page: 1 });
    throw new Error(`Liste des paiements impossible (code ${error.code})`);
  }
  const total = count ?? 0;
  return {
    items: (data ?? []) as unknown as AdminPayment[],
    total,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / PAYMENTS_PAGE_SIZE)),
  };
}

/** Détail d'un paiement avec ses opérations et ses remboursements ; nul s'il n'existe pas. */
export async function getAdminPayment(supabase: DbClient, id: string): Promise<AdminPaymentDetail | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const [payment, transactions, refunds] = await Promise.all([
    supabase.from('payments').select(DETAIL_COLUMNS).eq('id', id).maybeSingle(),
    supabase
      .from('payment_transactions')
      .select('id, type, status, amount_minor, occurred_at')
      .eq('payment_id', id)
      .order('occurred_at', { ascending: true }),
    supabase
      .from('refunds')
      .select('id, status, amount_minor, reason, created_at')
      .eq('payment_id', id)
      .order('created_at', { ascending: true }),
  ]);
  if (payment.error || transactions.error || refunds.error) throw new Error('Détail du paiement illisible');
  if (!payment.data) return null;
  return {
    ...(payment.data as unknown as Omit<AdminPaymentDetail, 'transactions' | 'refunds'>),
    transactions: transactions.data,
    refunds: refunds.data,
  };
}
