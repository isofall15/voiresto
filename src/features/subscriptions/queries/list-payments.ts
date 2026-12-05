import 'server-only';
import type { Locale } from '@/i18n/config';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import type { PaymentRow } from '../types/subscription';
import { PAYMENT_SELECT, toPaymentRow, type RawPayment } from './payment-rows';

/** Nombre de paiements montrés dans l'historique (les plus récents d'abord). */
export const PAYMENT_HISTORY_LIMIT = 30;

/**
 * Historique des paiements du restaurateur connecté, du plus récent au plus ancien. Lecture avec SON client : la RLS ne lui
 * renvoie que les paiements de ses restaurants. La requête est EN PLUS limitée à ses restaurants : sans ce filtre, la base
 * examinerait tous les paiements de la plateforme, ligne par ligne (docs/performance.md). Les opérations brutes des
 * prestataires (charge utile) ne sont jamais lues ici.
 */
export async function listOwnerPayments(locale: Locale): Promise<PaymentRow[]> {
  const auth = await requireUserOrRedirect(locale);
  const owned = await auth.supabase.from('restaurants').select('id').eq('owner_id', auth.userId);
  if (owned.error) throw new Error(`Lecture des restaurants impossible (code ${owned.error.code})`);
  if (owned.data.length === 0) return [];

  const { data, error } = await auth.supabase
    .from('payments')
    .select(PAYMENT_SELECT)
    .in(
      'restaurant_id',
      owned.data.map((restaurant) => restaurant.id),
    )
    .order('initiated_at', { ascending: false })
    .limit(PAYMENT_HISTORY_LIMIT);
  if (error) throw new Error(`Lecture des paiements impossible (code ${error.code})`);
  return (data as unknown as RawPayment[]).map(toPaymentRow);
}
