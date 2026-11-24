import type { BadgeTone } from '@/components/ui/Badge';
import type { IconName } from '@/components/ui/icon-data';
import { canStartPayment } from '@/lib/payments/state-machine';
import type { PaymentStatus, RestaurantStatus, SubscriptionStatus } from '../types/subscription';

/** Badge d'un paiement : teinte ET pictogramme distincts (la couleur ne porte jamais seule le sens). */
export const PAYMENT_STATUS_VIEW: Record<PaymentStatus, { tone: BadgeTone; icon: IconName }> = {
  pending: { tone: 'warning', icon: 'hourglass' },
  succeeded: { tone: 'success', icon: 'success' },
  failed: { tone: 'error', icon: 'error' },
  canceled: { tone: 'neutral', icon: 'close' },
  refunded: { tone: 'info', icon: 'info' },
  partially_refunded: { tone: 'info', icon: 'info' },
};

/**
 * Bouton proposé pour un restaurant : « Payer » (premier paiement, échec précédent, abonnement résilié) ou « Renouveler »
 * (abonnement actif ou expiré) ; aucun si le restaurant ne peut pas se payer (brouillon, suspendu, archivé...). Même règle que la
 * base (`canStartPayment`) : l'interface ne montre que ce que le serveur acceptera.
 */
export function cardAction(
  restaurant: RestaurantStatus,
  subscription: SubscriptionStatus,
): 'pay' | 'renew' | null {
  if (!canStartPayment(restaurant, subscription)) return null;
  return subscription === 'active' || subscription === 'expired' ? 'renew' : 'pay';
}

/** Date lisible dans la langue de l'interface, en UTC (l'échéance est une date de la plateforme, pas du fuseau du restaurateur). */
export function formatDay(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(iso),
  );
}
