/**
 * Ce qui reste à rembourser d'un paiement, pour l'AFFICHAGE de la commande. La base recalcule tout au moment de la demande :
 * même règle (paiement confirmé, aucune demande en attente, total des remboursements non échoués inférieur au montant).
 */
export function refundState(payment: {
  status: string;
  amount_minor: number;
  provider_reference: string | null;
  refunds: readonly { status: string; amount_minor: number }[];
}): { available: boolean; remainingMinor: number; pending: boolean } {
  const counted = payment.refunds.filter((refund) => refund.status !== 'failed');
  const remainingMinor = Math.max(
    0,
    payment.amount_minor - counted.reduce((total, refund) => total + refund.amount_minor, 0),
  );
  const pending = payment.refunds.some((refund) => refund.status === 'pending');
  const confirmed = payment.status === 'succeeded' || payment.status === 'partially_refunded';
  return {
    available: confirmed && payment.provider_reference !== null && !pending && remainingMinor > 0,
    remainingMinor,
    pending,
  };
}
