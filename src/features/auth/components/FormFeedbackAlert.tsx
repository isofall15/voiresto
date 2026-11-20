'use client';

import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import type { FormFeedback } from '../services/action-feedback';

type FormFeedbackAlertProps = {
  feedback: FormFeedback;
};

/** Message d'erreur d'un formulaire d'authentification : texte traduit, icône, jamais de détail technique. */
export function FormFeedbackAlert({ feedback }: FormFeedbackAlertProps) {
  const t = useTranslations('auth.errors.form');

  switch (feedback.kind) {
    case 'offline':
      return <Alert tone="warning">{t('offline')}</Alert>;
    case 'fixErrors':
      return <Alert tone="error">{t('fixErrors')}</Alert>;
    case 'rateLimited':
      return (
        <Alert tone="warning">
          {feedback.retryAfterSeconds > 90
            ? t('rateLimitedMinutes', { minutes: Math.ceil(feedback.retryAfterSeconds / 60) })
            : t('rateLimitedSeconds', { seconds: feedback.retryAfterSeconds })}
        </Alert>
      );
    case 'generic':
      return (
        <Alert tone="error">
          {t('generic')}
          {feedback.errorId ? (
            <>
              {' '}
              <span className="block text-sm">{t('reference', { errorId: feedback.errorId })}</span>
            </>
          ) : null}
        </Alert>
      );
  }
}
