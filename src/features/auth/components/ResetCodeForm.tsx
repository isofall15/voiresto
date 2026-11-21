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
import { Link } from '@/i18n/navigation';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { verifyResetCodeAction } from '../actions/verify-reset-code';
import { feedbackFor, type FormFeedback } from '../services/action-feedback';
import { OTP_LENGTH } from '../services/otp';
import { FormFeedbackAlert } from './FormFeedbackAlert';

type ResetCodeFormProps = {
  /** Adresse e-mail de la demande, déjà partiellement masquée par le serveur. */
  maskedEmail: string;
  /** Code valable : la saisie du nouveau mot de passe s'ouvre. */
  onVerified: () => void;
  /** Aucune demande en cours dans ce navigateur (cookie absent ou expiré). */
  onNoPending: () => void;
};

/** Problème propre au code, affiché sous le champ. */
type CodeProblem = 'incorrect' | 'expired' | 'incomplete' | { tooMany: number };

/**
 * Saisie du code reçu par e-mail (réinitialisation du mot de passe) : un seul champ à six chiffres (saisie numérique,
 * remplissage automatique, collage accepté avec ou sans espace), le focus dessus dès l'ouverture. Même protection que les autres
 * formulaires : verrou synchrone contre le double clic, message clair en cas de perte de connexion. Le texte reste identique que
 * le compte existe ou non (« si un compte existe… »).
 */
export function ResetCodeForm({ maskedEmail, onVerified, onNoPending }: ResetCodeFormProps) {
  const t = useTranslations('auth.reset');

  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<CodeProblem | null>(null);
  const [suspended, setSuspended] = useState(false);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const submitLock = useRef(false);
  const hydrated = useIsHydrated();

  // Focus automatique à l'ouverture : l'utilisateur n'a qu'à saisir ou coller le code.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    // OtpInput a déjà retiré tout ce qui n'est pas un chiffre.
    setCode(event.target.value);
    setProblem(null);
  }

  /** Collage : « 123 456 », « 123-456 » ou « Code : 123456 » donnent 123456. */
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
    setSuspended(false);

    try {
      const result = await verifyResetCodeAction({ code });
      if (!result.ok) {
        if (result.error.code === 'RATE_LIMITED') {
          setProblem({ tooMany: Math.ceil((result.error.retryAfterSeconds ?? 600) / 60) });
        } else if (result.error.code === 'VALIDATION') {
          setProblem('incomplete');
        } else {
          setFeedback(feedbackFor(result.error));
        }
      } else if (result.data.status === 'verified') {
        // Le verrou reste posé : le formulaire du nouveau mot de passe prend la place de celui-ci.
        onVerified();
        return;
      } else if (result.data.status === 'no_pending') {
        onNoPending();
        return;
      } else if (result.data.status === 'suspended') {
        setSuspended(true);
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

  function codeErrorMessage(): string | undefined {
    if (!problem) return undefined;
    if (typeof problem === 'object') return t('errors.tooMany', { minutes: problem.tooMany });
    return t(`errors.${problem}`);
  }
  const codeError = codeErrorMessage();

  return (
    <div className="flex flex-col gap-6">
      <Text>{t('codeIntro', { email: maskedEmail })}</Text>

      <form onSubmit={handleSubmit} method="post" noValidate className="flex flex-col gap-5">
        {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}
        {suspended ? <Alert tone="warning">{t('errors.suspended')}</Alert> : null}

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
          loadingLabel={t('codeSubmitting')}
        >
          {submitting ? t('codeSubmitting') : t('codeSubmit')}
        </Button>
      </form>

      <Alert tone="info">
        <div className="flex flex-col gap-3">
          <span>{t('notReceived')}</span>
          <span className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/forgot-password" className="font-bold underline">
              {t('newCode')}
            </Link>
            <Link href="/login" className="font-bold underline">
              {t('signIn')}
            </Link>
          </span>
        </div>
      </Alert>
    </div>
  );
}
