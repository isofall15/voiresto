'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { AppImage } from '@/components/ui/AppImage';
import { Button } from '@/components/ui/Button';
import { OtpInput } from '@/components/ui/OtpInput';
import { Text } from '@/components/ui/Text';
import { FormFeedbackAlert } from '@/features/auth/components/FormFeedbackAlert';
import { feedbackFor, type FormFeedback } from '@/features/auth/services/action-feedback';
import type { Locale } from '@/i18n/config';
import { hardNavigate } from '@/lib/utils/hard-navigate';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { startEnrolmentAction, verifySecondFactorAction } from '../actions/second-factor';

type Enrolment = { qrCode: string; secret: string; uri: string };

type SecondFactorFormProps = {
  locale: Locale;
  /** « enrol » : aucune application configurée ; « verify » : il reste à saisir son code. */
  mode: 'enrol' | 'verify';
};

const CODE_ID = 'second-factor-code';

/**
 * Double authentification d'un administrateur : configuration (code QR ou clé à recopier) puis saisie du code à six chiffres.
 * Une fois le code accepté, une navigation COMPLÈTE ouvre l'espace avec la session à deux facteurs.
 */
export function SecondFactorForm({ locale, mode }: SecondFactorFormProps) {
  const t = useTranslations('admin.mfa');
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [verifyOnly, setVerifyOnly] = useState(mode === 'verify');
  const [code, setCode] = useState('');
  const [error, setError] = useState<'invalid' | 'format' | null>(null);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const hydrated = useIsHydrated();

  async function run(task: () => Promise<boolean>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setFeedback(null);
    try {
      // Vrai : la page change, le bouton reste inactif jusque-là.
      if (await task()) return;
    } catch {
      setFeedback({ kind: 'offline' });
    }
    lock.current = false;
    setPending(false);
  }

  function start() {
    return run(async () => {
      const result = await startEnrolmentAction({});
      if (!result.ok) setFeedback(feedbackFor(result.error));
      else if (result.data.status === 'already_enrolled') setVerifyOnly(true);
      else setEnrolment(result.data);
      return false;
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError('format');
      document.getElementById(CODE_ID)?.focus();
      return;
    }
    setError(null);
    return run(async () => {
      const result = await verifySecondFactorAction({ code });
      if (!result.ok) {
        setFeedback(feedbackFor(result.error));
        return false;
      }
      if (result.data.status === 'verified') {
        hardNavigate(`/${locale}/admin`);
        return true;
      }
      if (result.data.status === 'not_enrolled') {
        setVerifyOnly(false);
        setEnrolment(null);
      } else {
        setError('invalid');
      }
      setCode('');
      return false;
    });
  }

  const needsEnrolment = !verifyOnly && !enrolment;

  return (
    <div className="flex flex-col gap-4">
      {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}

      {needsEnrolment ? (
        <>
          <Text>{t('enrolIntro')}</Text>
          <Button icon="lock" disabled={!hydrated} loading={pending} loadingLabel={t('starting')} onClick={start}>
            {pending ? t('starting') : t('start')}
          </Button>
        </>
      ) : (
        <>
          {enrolment ? (
            <div className="flex flex-col gap-3">
              <Text>{t('scan')}</Text>
              <AppImage
                src={enrolment.qrCode}
                alt={t('qrAlt')}
                ratio="dish"
                unoptimized
                sizes="256px"
                className="mx-auto max-w-64"
              />
              <Text>{t('secretLabel')}</Text>
              <code className="select-all rounded-lg bg-surface p-3 text-center text-base font-bold break-all" dir="ltr">
                {enrolment.secret}
              </code>
              <a className="inline-flex min-h-12 items-center justify-center font-bold text-green-700 underline" href={enrolment.uri}>
                {t('openApp')}
              </a>
            </div>
          ) : null}

          <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
            <OtpInput
              id={CODE_ID}
              label={t('codeLabel')}
              hint={t('verifyIntro')}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              error={error ? t(error === 'invalid' ? 'invalidCode' : 'codeFormat') : undefined}
            />
            <Button type="submit" icon="check" disabled={!hydrated} loading={pending} loadingLabel={t('submitting')}>
              {pending ? t('submitting') : t('submit')}
            </Button>
          </form>

          {verifyOnly ? <Alert tone="info">{t('lostDevice')}</Alert> : null}
        </>
      )}
    </div>
  );
}
