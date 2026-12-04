import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { loadOwnerPayment } from '../queries/load-payment';
import { formatDay } from '../services/subscription-view';
import { PaymentStatusBadge } from './PaymentStatusBadge';
import { PaymentWatcher } from './PaymentWatcher';

/**
 * Page de retour du prestataire : l'état du paiement est LU DANS LA BASE (jamais déduit de l'adresse ni d'un paramètre : un
 * « succès » ajouté à l'adresse ne change rien). « En attente » : la page se rafraîchit toute seule ; « confirmé » : l'abonnement
 * est actif ; « échoué » ou « annulé » : on peut réessayer sans rien perdre, aucun montant n'étant pris pour ce paiement.
 */
export async function PaymentReturnScreen({
  locale,
  reference,
}: {
  locale: Locale;
  reference: string;
}) {
  const t = await getTranslations('subscriptions');
  const payment = await loadOwnerPayment(locale, reference);
  const amount = formatMinorAmount(
    payment.amountMinor,
    payment.currencyCode,
    payment.decimals,
    locale,
  );
  const settled = payment.status === 'succeeded';
  const refunded = payment.status === 'refunded' || payment.status === 'partially_refunded';

  return (
    <main className="flex-1 py-8">
      <Container>
        <div
          className="mx-auto flex w-full max-w-3xl flex-col gap-6"
          data-payment-status={payment.status}
        >
          <Link href="/dashboard/subscriptions" className="font-bold text-green-700 underline">
            {t('return.back')}
          </Link>
          <Heading level={1}>{t('return.title')}</Heading>

          <div className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4">
            <p className="flex items-center gap-2 text-base font-bold text-ink">
              {payment.restaurantName}
            </p>
            {payment.purpose === 'sponsorship' ? (
              <p className="text-base text-ink">{t('sponsorship.label')}</p>
            ) : null}
            <p className="text-base text-ink">{amount}</p>
            {payment.method ? (
              <p className="text-base text-ink">{t(`methods.${payment.method}`)}</p>
            ) : null}
            <div>
              <PaymentStatusBadge status={payment.status} />
            </div>
          </div>

          {payment.status === 'pending' ? <PaymentWatcher /> : null}

          {settled ? (
            <Alert tone="success" title={t('return.succeededTitle')}>
              {payment.coversTo
                ? t(
                    payment.purpose === 'sponsorship'
                      ? 'return.sponsorshipSucceededBody'
                      : 'return.succeededBody',
                    { date: formatDay(payment.coversTo, locale) },
                  )
                : null}
            </Alert>
          ) : null}
          {refunded ? (
            <Alert tone="info" title={t('return.refundedTitle')}>
              {t('return.refundedBody')}
            </Alert>
          ) : null}
          {payment.status === 'failed' ? (
            <Alert tone="error" title={t('return.failedTitle')}>
              {t('return.failedBody')}
            </Alert>
          ) : null}
          {payment.status === 'canceled' ? (
            <Alert tone="info" title={t('return.canceledTitle')}>
              {t('return.canceledBody')}
            </Alert>
          ) : null}

          {settled ? (
            <Link
              href={`/dashboard/restaurants/${payment.restaurantId}`}
              className={buttonClasses({ variant: 'primary', fullWidth: true })}
            >
              <Icon name="restaurant" />
              {t('return.seeRestaurant')}
            </Link>
          ) : null}
          {payment.status === 'failed' || payment.status === 'canceled' ? (
            <Link
              href="/dashboard/subscriptions"
              className={buttonClasses({ variant: 'primary', fullWidth: true })}
            >
              <Icon name="creditCard" />
              {t('return.retry')}
            </Link>
          ) : null}
          <Text className="text-sm">{t('return.reference', { reference: payment.reference })}</Text>
        </div>
      </Container>
    </main>
  );
}
