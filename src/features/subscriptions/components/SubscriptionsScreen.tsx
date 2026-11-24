import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { listOwnerPayments } from '../queries/list-payments';
import { listSubscriptionCards } from '../queries/list-subscriptions';
import { PaymentHistory } from './PaymentHistory';
import { SubscriptionCard } from './SubscriptionCard';

/**
 * Page « Abonnements » du restaurateur : une carte par restaurant (état, échéance, prix, « Payer » ou « Renouveler ») puis
 * l'historique des paiements. Quand aucun prestataire de paiement n'est activé (cas de la production tant qu'aucun adaptateur réel
 * n'est livré, docs/payments.md, section 1), la page le dit une fois en haut et ne montre aucun bouton de paiement.
 */
export async function SubscriptionsScreen({ locale }: { locale: Locale }) {
  const t = await getTranslations('subscriptions');
  const [{ cards, paymentsClosed }, payments] = await Promise.all([
    listSubscriptionCards(locale),
    listOwnerPayments(locale),
  ]);

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <Link href="/dashboard" className="font-bold text-green-700 underline">
            {t('back')}
          </Link>
          <div className="flex flex-col gap-2">
            <Heading level={1}>{t('title')}</Heading>
            <Text>{t('intro')}</Text>
          </div>

          {paymentsClosed ? <Alert tone="info">{t('paymentsClosed')}</Alert> : null}

          {cards.length === 0 ? (
            <Text>{t('empty')}</Text>
          ) : (
            <div className="flex flex-col gap-4">
              {cards.map((card) => (
                <SubscriptionCard key={card.restaurantId} card={card} locale={locale} />
              ))}
            </div>
          )}

          <PaymentHistory payments={payments} locale={locale} />
        </div>
      </Container>
    </main>
  );
}
