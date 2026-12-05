'use client';

import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button, type ButtonVariant } from '@/components/ui/Button';
import type { IconName } from '@/components/ui/icon-data';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Text } from '@/components/ui/Text';
import { Textarea } from '@/components/ui/Textarea';
import type { ActionResult } from '@/lib/security/safe-action';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { useServerRefresh } from '@/lib/utils/use-server-refresh';
import { REASON_MAX, REASON_MIN, type AdminOutcome } from '../schemas/outcomes';
import { ActionProblem, type Problem } from './ActionProblem';

export type ReasonedValues = { reason: string; days: number | null };

type ReasonedActionProps = {
  label: string;
  icon: IconName;
  variant?: ButtonVariant;
  title: string;
  text: string;
  /** Message affiché après la réussite. */
  doneMessage: string;
  /** Motif exigé (défaut : oui). */
  needsReason?: boolean;
  /** Demande aussi un nombre de jours (prolongation d'un abonnement). */
  needsDays?: boolean;
  /** Action destructrice ou financière : une seconde confirmation, distincte, est demandée. */
  double?: boolean;
  /** Champ propre à l'action (choix d'une zone), affiché seulement quand la fenêtre est ouverte. */
  extra?: ReactNode;
  /** Message tant que ce champ n'est pas rempli : la confirmation est alors retenue. */
  missing?: string | undefined;
  /**
   * L'action n'est plus proposée dans l'état actuel : seul le résultat de la dernière exécution reste affiché. La
   * commande doit rester montée, sans quoi la relecture de la page ferait disparaître le message.
   */
  hidden?: boolean;
  /** Action serveur à exécuter après confirmation. */
  run: (values: ReasonedValues) => Promise<ActionResult<{ outcome: AdminOutcome }>>;
};

const MAX_DAYS = 365;

/**
 * Commande d'administration avec motif obligatoire : un grand bouton, une fenêtre qui demande le motif, une seconde
 * confirmation pour les actions destructrices ou financières, puis le résultat. La page est relue après la réussite.
 * Verrou contre le double clic. Le serveur et la base revérifient tout.
 */
export function ReasonedAction({
  label,
  icon,
  variant = 'outline',
  title,
  text,
  doneMessage,
  needsReason = true,
  needsDays = false,
  double = false,
  extra,
  missing,
  hidden = false,
  run,
}: ReasonedActionProps) {
  const t = useTranslations('admin.action');
  const outcomes = useTranslations('admin.outcome');
  const { refreshing, refresh } = useServerRefresh();
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'form' | 'final'>('form');
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('');
  const [fieldError, setFieldError] = useState<'reason' | 'days' | 'extra' | null>(null);
  const [pending, setPending] = useState(false);
  /** Message de réussite, figé au moment de l'action : les textes changent quand la page est relue. */
  const [done, setDone] = useState<string | null>(null);
  const [refused, setRefused] = useState<Exclude<AdminOutcome, 'done'> | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const lock = useRef(false);
  const hydrated = useIsHydrated();
  const [wasHidden, setWasHidden] = useState(hidden);
  // Une commande de nouveau proposée oublie son ancien résultat.
  if (wasHidden !== hidden) {
    setWasHidden(hidden);
    if (!hidden) setDone(null);
  }

  function close() {
    setOpen(false);
    setStep('form');
    setFieldError(null);
  }

  function values(): ReasonedValues {
    return { reason: reason.trim(), days: needsDays ? Number(days) : null };
  }

  function valid(): boolean {
    if (missing) {
      setFieldError('extra');
      return false;
    }
    if (needsDays) {
      const count = Number(days);
      if (!Number.isInteger(count) || count < 1 || count > MAX_DAYS) {
        setFieldError('days');
        return false;
      }
    }
    if (needsReason && reason.trim().length < REASON_MIN) {
      setFieldError('reason');
      return false;
    }
    setFieldError(null);
    return true;
  }

  async function execute() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setProblem(null);
    setRefused(null);
    setDone(null);
    try {
      const result = await run(values());
      if (!result.ok) {
        setProblem(result.error.code);
      } else if (result.data.outcome === 'done') {
        setDone(doneMessage);
        setReason('');
        setDays('');
        refresh();
      } else {
        setRefused(result.data.outcome);
        refresh();
      }
    } catch {
      setProblem('OFFLINE');
    }
    close();
    setPending(false);
    lock.current = false;
  }

  function confirm() {
    if (!valid()) return;
    if (double && step === 'form') {
      setStep('final');
      return;
    }
    void execute();
  }

  return (
    <div className="flex flex-col gap-2">
      {done ? <Alert tone="success">{done}</Alert> : null}
      {refused ? <Alert tone="warning">{outcomes(refused)}</Alert> : null}
      {problem ? <ActionProblem problem={problem} /> : null}
      {hidden ? null : (
        <Button variant={variant} icon={icon} fullWidth disabled={!hydrated || refreshing} onClick={() => setOpen(true)}>
          {label}
        </Button>
      )}
      <Modal open={open} onClose={close} title={title} closeLabel={t('cancel')}>
        <div className="flex flex-col gap-4">
          {step === 'form' ? (
            <>
              <Text>{text}</Text>
              {open ? extra : null}
              {fieldError === 'extra' && missing ? <Alert tone="warning">{missing}</Alert> : null}
              {needsDays ? (
                <Input
                  id={`${fieldId}-days`}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_DAYS}
                  label={t('daysLabel')}
                  hint={t('daysHint', { max: MAX_DAYS })}
                  error={fieldError === 'days' ? t('daysError', { max: MAX_DAYS }) : undefined}
                  value={days}
                  onChange={(event) => setDays(event.target.value)}
                />
              ) : null}
              {needsReason ? (
                <Textarea
                  id={`${fieldId}-reason`}
                  label={t('reasonLabel')}
                  hint={t('reasonHint')}
                  error={fieldError === 'reason' ? t('reasonError', { min: REASON_MIN }) : undefined}
                  maxLength={REASON_MAX}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              ) : null}
            </>
          ) : (
            <Alert tone="warning">{t('finalWarning')}</Alert>
          )}
          <Button icon="check" fullWidth loading={pending} loadingLabel={t('confirm')} onClick={confirm}>
            {step === 'final' ? t('finalConfirm') : double ? t('continue') : t('confirm')}
          </Button>
          <Button variant="outline" icon="close" fullWidth onClick={close}>
            {t('cancel')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
