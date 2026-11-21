'use client';

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
} from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { OtpInput } from '@/components/ui/OtpInput';
import { Text } from '@/components/ui/Text';
import { Link, useRouter } from '@/i18n/navigation';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { resendCodeAction } from '../actions/resend-code';
import { verifyEmailAction } from '../actions/verify-email';
import { feedbackFor, type FormFeedback } from '../services/action-feedback';
import { OTP_LENGTH, RESEND_DELAY_SECONDS } from '../services/otp';
import { FormFeedbackAlert } from './FormFeedbackAlert';

type VerifyEmailFormProps = {
  /** Adresse e-mail à vérifier, déjà partiellement masquée par le serveur. */
  maskedEmail: string;
  /** Secondes restantes avant de pouvoir renvoyer le code (calculées par le serveur depuis l'heure d'envoi). */
  initialResendSeconds: number;
  /**
   * Vrai quand l'utilisateur arrive de la connexion (mot de passe correct, adresse pas encore vérifiée) : aucun code n'a été
   * envoyé à l'instant, le texte le dit et le renvoi est proposé tout de suite.
   */
  fromLogin?: boolean;
};

/** Problème propre à la vérification du code, affiché sous le champ. */
type CodeProblem = 'incorrect' | 'expired' | 'incomplete' | { tooMany: number };

/**
 * Formulaire de vérification : un seul champ à six chiffres (saisie numérique, remplissage automatique du code reçu par
 * e-mail, collage accepté avec ou sans espace), le focus dessus dès l'ouverture, et un bouton « Renvoyer le code »
 * qui n'est actif qu'après 60 secondes (le serveur impose lui aussi ce délai).
 *
 * Même protection que l'inscription : verrou synchrone contre le double clic, message clair en cas de perte de
 * connexion, aucune donnée perdue.
 */
export function VerifyEmailForm({
  maskedEmail,
  initialResendSeconds,
  fromLogin = false,
}: VerifyEmailFormProps) {
  const t = useTranslations('auth.verify');
  const router = useRouter();

  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<CodeProblem | null>(null);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [resent, setResent] = useState(false);
  const [noPending, setNoPending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(initialResendSeconds);

  const inputRef = useRef<HTMLInputElement>(null);
  const submitLock = useRef(false);
  const resendLock = useRef(false);
  const hydrated = useIsHydrated();

  // Focus automatique à l'ouverture : l'utilisateur n'a qu'à saisir ou coller le code.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Compte à rebours du bouton « Renvoyer le code » (confort : le serveur impose le délai).
  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = setTimeout(() => setResendSeconds((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendSeconds]);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    // OtpInput a déjà retiré tout ce qui n'est pas un chiffre.
    setCode(event.target.value);
    setProblem(null);
  }

  /** Collage : « 123 456 », « 123-456 » ou « Code : 123456 » donnent 123456 (le champ natif couperait au sixième caractère). */
  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const digits = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (digits.length === 0) return;
    event.preventDefault();
    setCode(digits);
    setProblem(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;

    if (code.length !== OTP_LENGTH) {
      setProblem('incomplete');
      inputRef.current?.focus();
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setFeedback(null);
    setProblem(null);

    try {
      const result = await verifyEmailAction({ code });
      if (!result.ok) {
        if (result.error.code === 'RATE_LIMITED') {
          setProblem({ tooMany: Math.ceil((result.error.retryAfterSeconds ?? 600) / 60) });
        } else if (result.error.code === 'VALIDATION') {
          setProblem('incomplete');
        } else {
          setFeedback(feedbackFor(result.error));
        }
      } else if (result.data.status === 'verified') {
        // Session ouverte : direction le tableau de bord. Le verrou reste posé jusqu'au changement de page.
        router.push('/dashboard');
        return;
      } else if (result.data.status === 'no_pending') {
        setNoPending(true);
      } else {
        setProblem(result.data.status === 'expired_code' ? 'expired' : 'incorrect');
      }
    } catch {
      setFeedback({ kind: 'offline' });
    }
    submitLock.current = false;
    setSubmitting(false);
    inputRef.current?.focus();
  }

  async function handleResend() {
    if (resendLock.current || resendSeconds > 0) return;
    resendLock.current = true;
    setResending(true);
    setFeedback(null);
    setResent(false);

    try {
      const result = await resendCodeAction({});
      if (!result.ok) {
        if (result.error.code === 'RATE_LIMITED') {
          // Le serveur dit combien de temps il reste : le compte à rebours repart de cette valeur.
          setResendSeconds(Math.min(result.error.retryAfterSeconds ?? RESEND_DELAY_SECONDS, 600));
        } else {
          setFeedback(feedbackFor(result.error));
        }
      } else if (result.data.status === 'no_pending') {
        setNoPending(true);
      } else {
        setResent(true);
        setResendSeconds(result.data.retryAfterSeconds);
        setCode('');
        setProblem(null);
        inputRef.current?.focus();
      }
    } catch {
      setFeedback({ kind: 'offline' });
    }
    resendLock.current = false;
    setResending(false);
  }

  function codeErrorMessage(): string | undefined {
    if (!problem) return undefined;
    if (typeof problem === 'object') return t('errors.tooMany', { minutes: problem.tooMany });
    return t(`errors.${problem}`);
  }
  const codeError = codeErrorMessage();

  if (noPending) {
    return (
      <Alert tone="warning" title={t('noPending.title')}>
        <div className="flex flex-col gap-3">
          <span>{t('noPending.text')}</span>
          <Link href="/signup" className="font-bold underline">
            {t('noPending.action')}
          </Link>
        </div>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Text>{t(fromLogin ? 'introFromLogin' : 'intro', { email: maskedEmail })}</Text>

      <form onSubmit={handleSubmit} method="post" noValidate className="flex flex-col gap-5">
        {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}
        {resent ? <Alert tone="success">{t('resent')}</Alert> : null}

        <OtpInput
          ref={inputRef}
          label={t('codeLabel')}
          hint={t('codeHint')}
          length={OTP_LENGTH}
          required
          value={code}
          onChange={handleChange}
          onPaste={handlePaste}
          {...(codeError ? { error: codeError } : {})}
        />

        <Button
          type="submit"
          fullWidth
          icon="check"
          disabled={!hydrated}
          loading={submitting}
          loadingLabel={t('submitting')}
        >
          {submitting ? t('submitting') : t('submit')}
        </Button>
      </form>

      <div className="flex flex-col gap-3">
        <Button
          variant="outline"
          fullWidth
          disabled={!hydrated || resendSeconds > 0 || resending}
          onClick={handleResend}
        >
          {resendSeconds > 0 ? t('resendIn', { seconds: resendSeconds }) : t('resend')}
        </Button>
        <Link href="/signup" className="text-center font-bold text-green-700 underline">
          {t('changeEmail')}
        </Link>
      </div>

      <Alert tone="info">
        <div className="flex flex-col gap-3">
          <span>{t('notReceived')}</span>
          <span className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/login" className="font-bold underline">
              {t('signIn')}
            </Link>
            <Link href="/forgot-password" className="font-bold underline">
              {t('forgotPassword')}
            </Link>
          </span>
        </div>
      </Alert>
    </div>
  );
}
