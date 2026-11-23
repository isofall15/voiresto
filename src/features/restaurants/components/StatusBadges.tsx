import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { RESTAURANT_STATUS_VIEW, SUBSCRIPTION_STATUS_VIEW } from '../services/status';
import type { RestaurantStatus, SubscriptionStatus } from '../types/restaurant';

/** Badge du statut d'un restaurant : couleur, pictogramme distinct et texte (la couleur ne porte jamais seule le sens). */
export function RestaurantStatusBadge({ status }: { status: RestaurantStatus }) {
  const t = useTranslations('manageRestaurants.status');
  const view = RESTAURANT_STATUS_VIEW[status];
  return (
    <Badge tone={view.tone} icon={view.icon} data-status={status}>
      {t(status)}
    </Badge>
  );
}

/** Badge de l'état de l'abonnement d'un restaurant. */
export function SubscriptionBadge({ status }: { status: SubscriptionStatus }) {
  const t = useTranslations('manageRestaurants.subscription');
  const view = SUBSCRIPTION_STATUS_VIEW[status];
  return (
    <Badge tone={view.tone} icon={view.icon} data-subscription={status}>
      {t(status)}
    </Badge>
  );
}
