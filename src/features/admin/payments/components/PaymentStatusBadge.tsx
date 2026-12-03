import { getTranslations } from 'next-intl/server';
import { Badge } from '@/components/ui/Badge';
import { PAYMENT_STATUS_VIEW } from '@/features/subscriptions/services/subscription-view';
import type { AdminPayment } from '../queries/list-payments';

/** État d'un paiement : pictogramme et libellé communs à l'espace restaurateur. */
export async function PaymentStatusBadge({ status }: { status: AdminPayment['status'] }) {
  const t = await getTranslations('subscriptions.paymentStatus');
  const view = PAYMENT_STATUS_VIEW[status];
  return (
    <Badge tone={view.tone} icon={view.icon}>
      {t(status)}
    </Badge>
  );
}
