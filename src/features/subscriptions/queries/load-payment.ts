import 'server-only';
import { notFound } from 'next/navigation';
import type { Locale } from '@/i18n/config';
import { requireUserOrRedirect } from '@/lib/security/page-guard';
import { paymentReferenceSchema } from '../schemas/subscription';
import type { PaymentView } from '../types/subscription';
import { PAYMENT_SELECT, toPaymentRow, type RawPayment } from './payment-rows';

/**
 * Le paiement qu'affiche la page de retour, LU DANS LA BASE avec le client du restaurateur : la RLS ne renvoie que les paiements
 * de ses restaurants. Une référence mal formée, inconnue ou appartenant à un autre restaurateur donne le même « introuvable »
 * (on ne révèle pas l'existence du paiement d'autrui). L'état n'est JAMAIS déduit de l'adresse : un paramètre « succès » ajouté
 * par le navigateur ne change rien ici.
 */
export async function loadOwnerPayment(locale: Locale, reference: string): Promise<PaymentView> {
  const auth = await requireUserOrRedirect(locale);
  const parsed = paymentReferenceSchema.safeParse(reference);
  if (!parsed.success) notFound();

  const { data, error } = await auth.supabase
    .from('payments')
    .select(PAYMENT_SELECT)
    .eq('internal_reference', parsed.data)
    .maybeSingle();
  if (error) throw new Error(`Lecture du paiement impossible (code ${error.code})`);
  if (!data) notFound();
  return toPaymentRow(data as unknown as RawPayment);
}
