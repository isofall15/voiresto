import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { PAYMENT_STATUS_VIEW } from '../services/subscription-view';
import type { PaymentStatus } from '../types/subscription';

/** Badge de l'état d'un paiement : teinte, pictogramme distinct et texte. */
export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const t = useTranslations('subscriptions.paymentStatus');
  const view = PAYMENT_STATUS_VIEW[status];
  return (
    <Badge tone={view.tone} icon={view.icon} data-payment-status={status}>
      {t(status)}
    </Badge>
  );
}
