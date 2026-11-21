'use client';

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { resetPasswordAction } from '../actions/reset-password';
import { feedbackFor, firstCodePerField, type FormFeedback } from '../services/action-feedback';
import {
  validateConfirmation,
  validatePassword,
  type FieldProblem,
} from '../services/client-rules';
import { fieldMessageKey } from '../services/field-messages';
import { passwordStrength } from '../services/password-strength';
import { FormFeedbackAlert } from './FormFeedbackAlert';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';

type NewPasswordField = 'password' | 'confirmPassword';

const FIELD_IDS: Record<NewPasswordField, string> = {
  password: 'reset-password',
  confirmPassword: 'reset-confirm-password',
};

type NewPasswordFormProps = {
  /** Mot de passe changé : la confirmation s'affiche. */
  onDone: () => void;
  /** Le code vérifié n'est plus valable (dix minutes écoulées, session perdue) : il faut redemander un code. */
  onNoPending: () => void;
};

/**
 * Choix du nouveau mot de passe, après un code valable : le mot de passe, sa confirmation (mêmes règles qu'à l'inscription) et
 * l'indicateur de solidité. Validation instantanée pour le confort ; la référence reste le serveur (schéma strict), dont les
 * erreurs de champ (« trop faible », « identique à l'ancien ») s'affichent de la même façon. Le code reste valable après une
 * erreur de champ : l'utilisateur corrige et renvoie, sans redemander de code.
 */
export function NewPasswordForm({ onDone, onNoPending }: NewPasswordFormProps) {
  const t = useTranslations('auth.reset');
  const te = useTranslations('auth.errors');

  const [values, setValues] = useState<Record<NewPasswordField, string>>({
    password: '',
    confirmPassword: '',
  });
  const [touched, setTouched] = useState<Partial<Record<NewPasswordField, boolean>>>({});
  const [serverCodes, setServerCodes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [suspended, setSuspended] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const hydrated = useIsHydrated();

  const clientErrors: Partial<Record<NewPasswordField, FieldProblem>> = {};
  const passwordProblem = validatePassword(values.password);
  if (passwordProblem) clientErrors.password = passwordProblem;
  const confirmProblem = validateConfirmation(values.password, values.confirmPassword);
  if (confirmProblem) clientErrors.confirmPassword = confirmProblem;

  function messageFor(field: NewPasswordField): string | undefined {
    const problem = serverCodes[field] ?? (touched[field] ? clientErrors[field] : undefined);
    return problem ? te(`field.${fieldMessageKey(field, problem)}`) : undefined;
  }

  function handleChange(field: NewPasswordField) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setValues((current) => ({ ...current, [field]: event.target.value }));
      // Une modification : l'erreur du serveur sur l'ancienne valeur n'a plus de sens.
      setServerCodes((current) => {
        if (!(field in current)) return current;
        const next = { ...current };
        delete next[field];
        return next;
      });
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;

    const firstInvalid = (['password', 'confirmPassword'] as const).find((f) => clientErrors[f]);
    if (firstInvalid) {
      setTouched({ password: true, confirmPassword: true });
      setFeedback({ kind: 'fixErrors' });
      document.getElementById(FIELD_IDS[firstInvalid])?.focus();
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setFeedback(null);
    setSuspended(false);

    try {
      const result = await resetPasswordAction({
        password: values.password,
        confirmPassword: values.confirmPassword,
      });
      if (!result.ok) {
        if (result.error.code === 'VALIDATION') {
          setServerCodes(firstCodePerField(result.error));
          setTouched({ password: true, confirmPassword: true });
        }
        setFeedback(feedbackFor(result.error));
      } else if (result.data.status === 'reset') {
        // Le verrou reste posé : l'écran de confirmation prend la place du formulaire.
        onDone();
        return;
      } else if (result.data.status === 'no_pending') {
        onNoPending();
        return;
      } else {
        setSuspended(true);
      }
    } catch {
      // Connexion perdue pendant l'envoi : la saisie est conservée, l'utilisateur peut réessayer.
      setFeedback({ kind: 'offline' });
    }
    submitLock.current = false;
    setSubmitting(false);
  }

  return (
    <form onSubmit={handleSubmit} method="post" noValidate className="flex flex-col gap-5">
      {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}
      {suspended ? <Alert tone="warning">{t('errors.suspended')}</Alert> : null}

      <div className="flex flex-col gap-3">
        <PasswordInput
          id={FIELD_IDS.password}
          icon="lock"
          label={t('password.label')}
          hint={t('password.hint')}
          showLabel={t('password.show')}
          hideLabel={t('password.hide')}
          autoComplete="new-password"
          required
          value={values.password}
          onChange={handleChange('password')}
          onBlur={() => setTouched((current) => ({ ...current, password: true }))}
          {...errorProps(messageFor('password'))}
        />
        <PasswordStrengthMeter strength={passwordStrength(values.password)} />
      </div>

      <PasswordInput
        id={FIELD_IDS.confirmPassword}
        icon="lock"
        label={t('confirmPassword.label')}
        showLabel={t('password.show')}
        hideLabel={t('password.hide')}
        autoComplete="new-password"
        required
        value={values.confirmPassword}
        onChange={handleChange('confirmPassword')}
        onBlur={() => setTouched((current) => ({ ...current, confirmPassword: true }))}
        {...errorProps(messageFor('confirmPassword'))}
      />

      <Button
        type="submit"
        fullWidth
        icon="check"
        disabled={!hydrated}
        loading={submitting}
        loadingLabel={t('passwordSubmitting')}
      >
        {submitting ? t('passwordSubmitting') : t('passwordSubmit')}
      </Button>
    </form>
  );
}

/** Propriété `error` d'un champ, présente seulement s'il y a un message (exactOptionalPropertyTypes). */
function errorProps(message: string | undefined): { error?: string } {
  return message ? { error: message } : {};
}
