'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { useRouter } from '@/i18n/navigation';

/** Intervalle entre deux actualisations de la page, en millisecondes, et nombre maximal d'actualisations automatiques. */
export const REFRESH_INTERVAL_MS = 3000;
export const MAX_AUTOMATIC_REFRESHES = 40;

/**
 * Attente de la confirmation d'un paiement : tant que la page de retour montre « en attente », elle se RAFRAÎCHIT d'elle-même
 * (la page du serveur relit la base à chaque rafraîchissement : un événement confirmé par le webhook apparaît au tour suivant). Ce
 * composant est démonté dès que le paiement n'est plus en attente. Au bout de 40 actualisations (2 minutes), il cesse d'interroger
 * le serveur et propose une vérification manuelle : une page oubliée ouverte ne harcèle pas le serveur.
 */
export function PaymentWatcher() {
  const t = useTranslations('subscriptions.return');
  const router = useRouter();
  const [refreshes, setRefreshes] = useState(0);
  const stalled = refreshes >= MAX_AUTOMATIC_REFRESHES;

  useEffect(() => {
    if (stalled) return;
    const timer = setTimeout(() => {
      router.refresh();
      setRefreshes((count) => count + 1);
    }, REFRESH_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [refreshes, stalled, router]);

  if (stalled) {
    return (
      <div className="flex flex-col gap-3">
        <Alert tone="warning">{t('stalled')}</Alert>
        <Button
          icon="hourglass"
          onClick={() => {
            router.refresh();
            setRefreshes(0);
          }}
        >
          {t('check')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2" role="status" aria-live="polite">
      <p className="flex items-center gap-2 text-lg font-bold text-ink">
        <Icon name="spinner" className="animate-spin text-green-700 motion-reduce:animate-none" />
        {t('waiting')}
      </p>
      <Text>{t('waitingHint')}</Text>
    </div>
  );
}
