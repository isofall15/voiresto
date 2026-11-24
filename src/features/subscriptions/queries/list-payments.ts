import 'server-only';
import type { Locale } from '@/i18n/config';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import type { PaymentRow } from '../types/subscription';
import { PAYMENT_SELECT, toPaymentRow, type RawPayment } from './payment-rows';

/** Nombre de paiements montrés dans l'historique (les plus récents d'abord). */
export const PAYMENT_HISTORY_LIMIT = 30;

/**
 * Historique des paiements du restaurateur connecté, du plus récent au plus ancien. Lecture avec SON client : la RLS ne lui
 * renvoie que les paiements de ses restaurants. Les opérations brutes des prestataires (charge utile) ne sont jamais lues ici.
 */
export async function listOwnerPayments(locale: Locale): Promise<PaymentRow[]> {
  const auth = await requireUserOrRedirect(locale);
  const { data, error } = await auth.supabase
    .from('payments')
    .select(PAYMENT_SELECT)
    .order('initiated_at', { ascending: false })
    .limit(PAYMENT_HISTORY_LIMIT);
  if (error) throw new Error(`Lecture des paiements impossible (code ${error.code})`);
  return (data as unknown as RawPayment[]).map(toPaymentRow);
}
