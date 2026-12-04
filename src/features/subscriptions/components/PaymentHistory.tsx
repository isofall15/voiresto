import { getTranslations } from 'next-intl/server';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { formatMinorAmount } from '@/lib/payments/pricing';
import { formatDay } from '../services/subscription-view';
import type { PaymentRow } from '../types/subscription';
import { PaymentStatusBadge } from './PaymentStatusBadge';

/** Historique des paiements du restaurateur : date, restaurant, montant dans sa devise, moyen et état. Chaque ligne ouvre le détail. */
export async function PaymentHistory({
  payments,
  locale,
}: {
  payments: PaymentRow[];
  locale: Locale;
}) {
  const t = await getTranslations('subscriptions');

  return (
    <section aria-labelledby="payment-history-title" className="flex flex-col gap-3">
      <Heading level={2} id="payment-history-title">
        {t('history.title')}
      </Heading>
      {payments.length === 0 ? (
        <Text>{t('history.empty')}</Text>
      ) : (
        <ul className="flex flex-col gap-2">
          {payments.map((payment) => (
            <li key={payment.reference}>
              <Link
                href={`/dashboard/subscriptions/return?ref=${payment.reference}`}
                className="flex flex-col gap-1 rounded-xl border border-line bg-white p-4 hover:bg-green-50"
              >
                <span className="text-base font-bold text-ink">{payment.restaurantName}</span>
                {payment.purpose === 'sponsorship' ? (
                  <span className="text-base text-ink">{t('sponsorship.label')}</span>
                ) : null}
                <span className="text-base text-ink">
                  {formatMinorAmount(
                    payment.amountMinor,
                    payment.currencyCode,
                    payment.decimals,
                    locale,
                  )}
                  {payment.method ? ` · ${t(`methods.${payment.method}`)}` : ''}
                </span>
                <span className="text-sm text-ink-muted">
                  {formatDay(payment.initiatedAt, locale)}
                </span>
                <span>
                  <PaymentStatusBadge status={payment.status} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
