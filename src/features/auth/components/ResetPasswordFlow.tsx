'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { hardNavigate } from '@/lib/utils/hard-navigate';
import { NewPasswordForm } from './NewPasswordForm';
import { ResetCodeForm } from './ResetCodeForm';

type Step = 'code' | 'password' | 'done' | 'none';

type ResetPasswordFlowProps = {
  /** Étape décidée par le serveur d'après les cookies signés (voir services/reset-view.ts). */
  initialStep: Step;
  /** Adresse de la demande, partiellement masquée (étape « code »). */
  maskedEmail?: string;
  /** Langue de la page : destination de « Ouvrir mon espace ». */
  locale: Locale;
};

/**
 * Parcours de réinitialisation sur UNE page : saisie du code, puis nouveau mot de passe, puis confirmation. Chaque étape ne
 * s'ouvre qu'après la précédente ; recharger la page reprend à l'étape que décident les cookies signés du navigateur.
 * « Aucune demande en cours » (cookie expiré, session perdue) renvoie à la demande d'un code.
 */
export function ResetPasswordFlow({
  initialStep,
  maskedEmail = '',
  locale,
}: ResetPasswordFlowProps) {
  const t = useTranslations('auth.reset');
  const [step, setStep] = useState<Step>(initialStep);

  if (step === 'none') {
    return (
      <Alert tone="warning" title={t('noPending.title')}>
        <div className="flex flex-col gap-3">
          <span>{t('noPending.text')}</span>
          <Link href="/forgot-password" className="font-bold underline">
            {t('noPending.action')}
          </Link>
        </div>
      </Alert>
    );
  }

  if (step === 'done') {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="success" title={t('done.title')}>
          {t('done.text')}
        </Alert>
        {/* Navigation COMPLÈTE : l'espace s'ouvre avec la session qui vient d'être ouverte et un cache de navigation neuf. */}
        <Button fullWidth icon="check" onClick={() => hardNavigate(`/${locale}/dashboard`)}>
          {t('done.action')}
        </Button>
      </div>
    );
  }

  if (step === 'password') {
    return (
      <div className="flex flex-col gap-6">
        <Text>{t('passwordIntro')}</Text>
        <NewPasswordForm onDone={() => setStep('done')} onNoPending={() => setStep('none')} />
      </div>
    );
  }

  return (
    <ResetCodeForm
      maskedEmail={maskedEmail}
      onVerified={() => setStep('password')}
      onNoPending={() => setStep('none')}
    />
  );
}
