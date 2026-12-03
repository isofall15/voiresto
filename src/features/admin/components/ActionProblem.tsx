'use client';

import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import type { ErrorCode } from '@/lib/security/errors';

export type Problem = ErrorCode | 'OFFLINE';

/** Message d'échec d'une commande d'administration : texte traduit du code, jamais de détail technique. */
export function ActionProblem({ problem }: { problem: Problem }) {
  const codes = useTranslations('errors.codes');
  const form = useTranslations('auth.errors.form');

  return (
    <Alert tone={problem === 'OFFLINE' ? 'warning' : 'error'}>
      {problem === 'OFFLINE' ? form('offline') : codes(problem)}
    </Alert>
  );
}
