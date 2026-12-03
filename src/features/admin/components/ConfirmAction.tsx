'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button, type ButtonVariant } from '@/components/ui/Button';
import type { IconName } from '@/components/ui/icon-data';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { useRouter } from '@/i18n/navigation';
import type { ActionResult } from '@/lib/security/safe-action';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { ActionProblem, type Problem } from './ActionProblem';

type ConfirmActionProps = {
  label: string;
  icon: IconName;
  variant?: ButtonVariant;
  /** Titre et texte de la fenêtre de confirmation. */
  title: string;
  text: string;
  /** Message affiché après la réussite. */
  doneMessage: string;
  /** Action serveur à exécuter après confirmation. */
  run: () => Promise<ActionResult<unknown>>;
};

/**
 * Commande sensible de l'administration : un grand bouton, une fenêtre de confirmation, puis le résultat. La page est relue
 * après la réussite. Verrou contre le double clic.
 */
export function ConfirmAction({
  label,
  icon,
  variant = 'outline',
  title,
  text,
  doneMessage,
  run,
}: ConfirmActionProps) {
  const t = useTranslations('admin.user');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const lock = useRef(false);
  const hydrated = useIsHydrated();

  async function confirm() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setProblem(null);
    setDone(null);
    try {
      const result = await run();
      if (result.ok) {
        setDone(doneMessage);
        router.refresh();
      } else {
        setProblem(result.error.code);
      }
    } catch {
      setProblem('OFFLINE');
    }
    setOpen(false);
    setPending(false);
    lock.current = false;
  }

  return (
    <div className="flex flex-col gap-2">
      {done ? <Alert tone="success">{done}</Alert> : null}
      {problem ? <ActionProblem problem={problem} /> : null}
      <Button
        variant={variant}
        icon={icon}
        fullWidth
        disabled={!hydrated}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={title} closeLabel={t('cancel')}>
        <div className="flex flex-col gap-4">
          <Text>{text}</Text>
          <Button icon="check" fullWidth loading={pending} loadingLabel={t('confirm')} onClick={confirm}>
            {t('confirm')}
          </Button>
          <Button variant="outline" icon="close" fullWidth onClick={() => setOpen(false)}>
            {t('cancel')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
