import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { Alert } from '@/components/ui/Alert';
import { buttonClasses } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import {
  RestaurantStatusBadge,
  SubscriptionBadge,
} from '@/features/restaurants/components/StatusBadges';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { formatDay } from '../services/subscription-view';
import type { SubscriptionCardData } from '../types/subscription';
import { PayPanel } from './PayPanel';
import { SponsorshipBlock } from './SponsorshipBlock';

/**
 * Carte d'un restaurant sur la page « Abonnements » : nom, états (pictogramme + texte), échéance, prix du mois et bouton « Payer »
 * ou « Renouveler ». Seul ce que le serveur accepterait est proposé : pas de bouton si le restaurant ne peut pas se payer, si aucun
 * prestataire n'est activé, s'il n'y a pas de prix pour la devise, ou si une tentative récente est déjà en attente.
 */
export async function SubscriptionCard({
  card,
  locale,
}: {
  card: SubscriptionCardData;
  locale: Locale;
}) {
  const t = await getTranslations('subscriptions');
  const restaurants = await getTranslations('manageRestaurants');
  const priceLabel = card.price
    ? t('price', {
        amount: formatMinorAmount(
          card.price.amountMinor,
          card.price.currencyCode,
          card.price.decimals,
          locale,
        ),
      })
    : null;

  let panel: ReactNode;
  if (card.adminHold) {
    panel = <Alert tone="error">{restaurants('adminHold')}</Alert>;
  } else if (card.action === null) {
    panel = <Alert tone="info">{t('notPayable')}</Alert>;
  } else if (card.paymentsClosed) {
    // L'avis « paiement bientôt disponible » est affiché une seule fois, en haut de la page.
    panel = null;
  } else if (card.pendingReference) {
    panel = (
      <div className="flex flex-col gap-3">
        <Alert tone="warning">{t('inProgress')}</Alert>
        <Link
          href={`/dashboard/subscriptions/return?ref=${card.pendingReference}`}
          className={buttonClasses({ variant: 'outline', fullWidth: true })}
        >
          <Icon name="hourglass" />
          {t('seePayment')}
        </Link>
      </div>
    );
  } else if (!card.price || !priceLabel) {
    panel = <Alert tone="info">{t('noPrice')}</Alert>;
  } else if (card.methods.length === 0) {
    panel = <Alert tone="info">{t('noMethods')}</Alert>;
  } else {
    panel = (
      <PayPanel
        restaurantId={card.restaurantId}
        locale={locale}
        action={card.action}
        methods={card.methods}
        priceLabel={priceLabel}
        sharesIdentity={card.sharesIdentity === true}
      />
    );
  }

  return (
    <Card as="article" data-restaurant-id={card.restaurantId}>
      <CardBody>
        <Heading level={2}>{card.name}</Heading>
        <div className="flex flex-wrap gap-2">
          <RestaurantStatusBadge status={card.restaurantStatus} />
          <SubscriptionBadge status={card.subscriptionStatus} />
        </div>
        <Text className="flex items-center gap-2">
          <Icon name="clock" className="text-green-700" />
          {card.expiresAt
            ? t('expiresOn', { date: formatDay(card.expiresAt, locale) })
            : t('neverPaid')}
        </Text>
        {priceLabel ? <Text className="font-bold">{priceLabel}</Text> : null}
        {/* Abonnement expiré : le restaurant n'est plus visible, mais le propriétaire garde l'accès et peut renouveler. */}
        {card.subscriptionStatus === 'expired' ? (
          <Alert tone="warning">{t('expiredNotice')}</Alert>
        ) : null}
        {panel}
        {card.sponsorship ? <SponsorshipBlock card={card} offer={card.sponsorship} locale={locale} /> : null}
      </CardBody>
    </Card>
  );
}
