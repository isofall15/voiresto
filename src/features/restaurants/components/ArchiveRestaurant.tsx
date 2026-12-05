'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { FormFeedbackAlert } from '@/features/auth/components/FormFeedbackAlert';
import { feedbackFor, type FormFeedback } from '@/features/auth/services/action-feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { useServerRefresh } from '@/lib/utils/use-server-refresh';
import { archiveRestaurantAction } from '../actions/archive-restaurant';

/**
 * Archivage (suppression logique) d'un restaurant, APRÈS CONFIRMATION EXPLICITE : un premier bouton ouvre une fenêtre qui explique
 * la conséquence, un second bouton (« Oui, archiver ») confirme. Le serveur exige en plus le champ `confirm`.
 */
export function ArchiveRestaurant({ restaurantId }: { restaurantId: string }) {
  const t = useTranslations('manageRestaurants.archive');
  const { refreshing, refresh } = useServerRefresh();
  const hydrated = useIsHydrated();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const lock = useRef(false);

  async function confirm() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const result = await archiveRestaurantAction({ restaurantId, confirm: true });
      if (result.ok) {
        setOpen(false);
        refresh();
      } else {
        setFeedback(feedbackFor(result.error));
      }
    } catch {
      setFeedback({ kind: 'offline' });
    }
    lock.current = false;
    setBusy(false);
  }

  return (
    <>
      <Button variant="danger" icon="close" disabled={!hydrated || refreshing} onClick={() => setOpen(true)}>
        {t('open')}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('title')} closeLabel={t('close')}>
        <div className="flex flex-col gap-3">
          <Text>{t('text')}</Text>
          {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}
          <Button variant="danger" icon="close" loading={busy} loadingLabel={t('working')} onClick={() => void confirm()}>
            {t('confirm')}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
        </div>
      </Modal>
    </>
  );
}
