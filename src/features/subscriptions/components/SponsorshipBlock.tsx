import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { formatDay } from '../services/subscription-view';
import type { SponsorshipOffer, SubscriptionCardData } from '../types/subscription';
import { PayPanel } from './PayPanel';

/**
 * « Mise en avant » d'un restaurant visible du public : un mois en « Sponsorisé », payé comme l'abonnement. Aucun bouton sans
 * prix fixé par le propriétaire, sans moyen de paiement, ou quand une tentative récente est en attente. Quand aucun
 * prestataire n'est activé, l'avis général de la page suffit.
 */
export function SponsorshipBlock({
  card,
  offer,
  locale,
}: {
  card: SubscriptionCardData;
  offer: SponsorshipOffer;
  locale: Locale;
}) {
  const t = useTranslations('subscriptions');
  const priceLabel = offer.price
    ? t('price', {
        amount: formatMinorAmount(
          offer.price.amountMinor,
          offer.price.currencyCode,
          offer.price.decimals,
          locale,
        ),
      })
    : null;

  return (
    <section
      aria-label={t('sponsorship.blockLabel', { name: card.name })}
      className="flex flex-col gap-3 border-t border-line pt-4"
    >
      <Heading level={3}>{t('sponsorship.title')}</Heading>
      <Text>{t('sponsorship.intro')}</Text>
      {offer.activeUntil ? (
        <p>
          <Badge tone="sponsored" icon="arrowUp">
            {t('sponsorship.active', { date: formatDay(offer.activeUntil, locale) })}
          </Badge>
        </p>
      ) : null}
      {card.paymentsClosed ? null : offer.pendingReference ? (
        <>
          <Alert tone="warning">{t('inProgress')}</Alert>
          <Link
            href={`/dashboard/subscriptions/return?ref=${offer.pendingReference}`}
            className={buttonClasses({ variant: 'outline', fullWidth: true })}
          >
            <Icon name="hourglass" />
            {t('seePayment')}
          </Link>
        </>
      ) : !priceLabel ? (
        <Alert tone="info">{t('sponsorship.unavailable')}</Alert>
      ) : card.methods.length === 0 ? (
        <Alert tone="info">{t('noMethods')}</Alert>
      ) : (
        <>
          <Text className="font-bold">{priceLabel}</Text>
          <PayPanel
            purpose="sponsorship"
            restaurantId={card.restaurantId}
            locale={locale}
            action={offer.activeUntil ? 'renew' : 'pay'}
            methods={card.methods}
            priceLabel={priceLabel}
            sharesIdentity={card.sharesIdentity === true}
          />
        </>
      )}
    </section>
  );
}
