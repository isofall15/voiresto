'use client';

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Link } from '@/i18n/navigation';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { changePasswordAction } from '../actions/change-password';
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

type ChangePasswordField = 'currentPassword' | 'password' | 'confirmPassword';

const FIELD_IDS: Record<ChangePasswordField, string> = {
  currentPassword: 'change-current-password',
  password: 'change-password',
  confirmPassword: 'change-confirm-password',
};

const EMPTY: Record<ChangePasswordField, string> = {
  currentPassword: '',
  password: '',
  confirmPassword: '',
};

/**
 * Formulaire « changer mon mot de passe » de « Mon profil » : le mot de passe ACTUEL (contrôlé par le serveur), le nouveau (mêmes
 * règles qu'à l'inscription, avec l'indicateur de solidité) et sa confirmation. Validation instantanée pour le confort ; la
 * référence reste le serveur (schéma strict de `changePasswordAction`), dont les erreurs de champ s'affichent de la même façon
 * (« mot de passe actuel incorrect », « identique à l'ancien », « trop faible »).
 *
 * Même protections que les autres formulaires : verrou posé de façon synchrone contre le double clic, bouton inactif tant que la
 * page n'est pas hydratée, message clair si la connexion est perdue (la saisie est conservée). Après un succès, les trois champs
 * sont vidés : aucun mot de passe ne reste dans la page. Le lien « mot de passe actuel oublié » ouvre la réinitialisation.
 */
export function ChangePasswordForm() {
  const t = useTranslations('auth.changePassword');
  const te = useTranslations('auth.errors');

  const [values, setValues] = useState<Record<ChangePasswordField, string>>(EMPTY);
  const [touched, setTouched] = useState<Partial<Record<ChangePasswordField, boolean>>>({});
  const [serverCodes, setServerCodes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const hydrated = useIsHydrated();

  const clientErrors: Partial<Record<ChangePasswordField, FieldProblem | 'same_as_current'>> = {};
  if (values.currentPassword.length === 0) clientErrors.currentPassword = 'required';
  const passwordProblem = validatePassword(values.password);
  if (passwordProblem) clientErrors.password = passwordProblem;
  else if (values.password === values.currentPassword) clientErrors.password = 'same_as_current';
  const confirmProblem = validateConfirmation(values.password, values.confirmPassword);
  if (confirmProblem) clientErrors.confirmPassword = confirmProblem;

  function messageFor(field: ChangePasswordField): string | undefined {
    const problem = serverCodes[field] ?? (touched[field] ? clientErrors[field] : undefined);
    return problem ? te(`field.${fieldMessageKey(field, problem)}`) : undefined;
  }

  function handleChange(field: ChangePasswordField) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setValues((current) => ({ ...current, [field]: event.target.value }));
      setSaved(false);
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
    // Double clic : le verrou est posé avant tout `await` et avant le prochain rendu.
    if (submitLock.current) return;

    const firstInvalid = (['currentPassword', 'password', 'confirmPassword'] as const).find(
      (field) => clientErrors[field],
    );
    if (firstInvalid) {
      setTouched({ currentPassword: true, password: true, confirmPassword: true });
      setFeedback({ kind: 'fixErrors' });
      document.getElementById(FIELD_IDS[firstInvalid])?.focus();
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setFeedback(null);
    setSaved(false);

    try {
      const result = await changePasswordAction({
        currentPassword: values.currentPassword,
        password: values.password,
        confirmPassword: values.confirmPassword,
      });
      if (result.ok) {
        setValues(EMPTY);
        setTouched({});
        setServerCodes({});
        setSaved(true);
      } else {
        if (result.error.code === 'VALIDATION') {
          const codes = firstCodePerField(result.error);
          setServerCodes(codes);
          setTouched({ currentPassword: true, password: true, confirmPassword: true });
          const first = (['currentPassword', 'password', 'confirmPassword'] as const).find(
            (field) => codes[field],
          );
          if (first) document.getElementById(FIELD_IDS[first])?.focus();
        }
        setFeedback(feedbackFor(result.error));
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
      {saved ? <Alert tone="success">{t('success')}</Alert> : null}
      {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}

      <PasswordInput
        id={FIELD_IDS.currentPassword}
        icon="lock"
        label={t('currentPassword.label')}
        showLabel={t('password.show')}
        hideLabel={t('password.hide')}
        autoComplete="current-password"
        required
        value={values.currentPassword}
        onChange={handleChange('currentPassword')}
        onBlur={() => setTouched((current) => ({ ...current, currentPassword: true }))}
        {...errorProps(messageFor('currentPassword'))}
      />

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
        loadingLabel={t('submitting')}
      >
        {submitting ? t('submitting') : t('submit')}
      </Button>

      <Link href="/forgot-password" className="text-center font-bold text-green-700 underline">
        {t('forgot')}
      </Link>
    </form>
  );
}

/** Propriété `error` d'un champ, présente seulement s'il y a un message (exactOptionalPropertyTypes). */
function errorProps(message: string | undefined): { error?: string } {
  return message ? { error: message } : {};
}
