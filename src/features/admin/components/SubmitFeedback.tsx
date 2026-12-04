'use client';

import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { ActionProblem } from './ActionProblem';
import type { AdminSubmitState } from './use-admin-submit';

/** Résultat d'un envoi : réussite, refus expliqué, ou problème technique (jamais de détail). */
export function SubmitFeedback({ state, doneMessage }: { state: AdminSubmitState; doneMessage: string }) {
  const outcomes = useTranslations('admin.outcome');

  return (
    <>
      {state.done ? <Alert tone="success">{doneMessage}</Alert> : null}
      {state.refused ? <Alert tone="warning">{outcomes(state.refused)}</Alert> : null}
      {state.problem ? <ActionProblem problem={state.problem} /> : null}
    </>
  );
}
