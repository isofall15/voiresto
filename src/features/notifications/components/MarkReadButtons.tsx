'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { useRouter } from '@/i18n/navigation';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from '../actions/notifications';

/**
 * Boutons du centre de notifications (les seules îles interactives de la page : le reste est rendu par le serveur). Chaque bouton
 * appelle une action serveur puis RAFRAÎCHIT la page : la liste et le compteur de la cloche se relisent depuis la base. En cas
 * d'échec, un message simple s'affiche (jamais le détail de l'erreur).
 */
function useMarkRead(run: () => Promise<{ ok: boolean }>) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  const trigger = () => {
    setFailed(false);
    startTransition(async () => {
      try {
        const result = await run();
        if (result.ok) router.refresh();
        else setFailed(true);
      } catch {
        setFailed(true);
      }
    });
  };
  return { trigger, pending, failed };
}

export function MarkReadButton({ id }: { id: string }) {
  const t = useTranslations('notifications');
  const { trigger, pending, failed } = useMarkRead(() => markNotificationReadAction({ id }));
  const hydrated = useIsHydrated();
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="outline"
        icon="success"
        disabled={!hydrated}
        loading={pending}
        loadingLabel={t('markRead')}
        onClick={trigger}
      >
        {t('markRead')}
      </Button>
      {failed ? <Alert tone="error">{t('error')}</Alert> : null}
    </div>
  );
}

export function MarkAllReadButton() {
  const t = useTranslations('notifications');
  const { trigger, pending, failed } = useMarkRead(() => markAllNotificationsReadAction({}));
  const hydrated = useIsHydrated();
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="outline"
        icon="success"
        disabled={!hydrated}
        loading={pending}
        loadingLabel={t('markAllRead')}
        onClick={trigger}
      >
        {t('markAllRead')}
      </Button>
      {failed ? <Alert tone="error">{t('error')}</Alert> : null}
    </div>
  );
}
