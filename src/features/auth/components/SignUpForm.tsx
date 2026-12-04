'use client';

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link, useRouter } from '@/i18n/navigation';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { signUpAction } from '../actions/sign-up';
import { feedbackFor, firstCodePerField, type FormFeedback } from '../services/action-feedback';
import {
  buildPhone,
  validateSignUp,
  type PhoneContext,
  type SignUpErrors,
  type SignUpField,
  type SignUpValues,
} from '../services/client-rules';
import { fieldMessageKey } from '../services/field-messages';
import { passwordStrength } from '../services/password-strength';
import type { DialCodeOption } from '../types/dial-code';
import { FormFeedbackAlert } from './FormFeedbackAlert';
import { PasswordStrengthMeter } from './PasswordStrengthMeter';

const EMPTY_VALUES: SignUpValues = {
  fullName: '',
  email: '',
  phone: '',
  password: '',
  confirmPassword: '',
};

/** Ordre des champs à l'écran : le premier champ en erreur reçoit le focus. */
const FIELD_ORDER: SignUpField[] = ['fullName', 'email', 'phone', 'password', 'confirmPassword'];

const FIELD_IDS: Record<SignUpField, string> = {
  fullName: 'signup-full-name',
  email: 'signup-email',
  phone: 'signup-phone',
  password: 'signup-password',
  confirmPassword: 'signup-confirm-password',
};

type SignUpFormProps = {
  /** Pays et indicatifs lus dans la table `countries` ; liste vide : le numéro se tape avec son « + ». */
  dialOptions: readonly DialCodeOption[];
};

/**
 * Formulaire d'inscription : une seule colonne, de grands champs, une seule soumission.
 *
 * Validation instantanée pour le confort (services/client-rules.ts) ; la référence reste le serveur, dont les erreurs de
 * champ sont affichées de la même façon. Protection contre le double clic : un verrou posé de façon SYNCHRONE (une
 * référence, pas un état qui n'est relu qu'au prochain rendu) évite d'envoyer deux fois la même inscription. Si la
 * connexion est perdue pendant l'envoi, un message clair s'affiche et la saisie est conservée (aucun champ n'est vidé).
 */
export function SignUpForm({ dialOptions }: SignUpFormProps) {
  const t = useTranslations('auth.signup');
  const te = useTranslations('auth.errors');
  const locale = useLocale() as Locale;
  const router = useRouter();

  const [values, setValues] = useState<SignUpValues>(EMPTY_VALUES);
  const [touched, setTouched] = useState<Partial<Record<SignUpField, boolean>>>({});
  const [serverCodes, setServerCodes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  // Pays choisi dans la liste des indicatifs (code ISO du pays) ; il ne fait pas partie des champs du profil.
  const [phoneCountry, setPhoneCountry] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const hydrated = useIsHydrated();

  const dialCode = dialOptions.find((option) => option.iso2 === phoneCountry)?.dialCode ?? '';
  const phoneContext: PhoneContext = { dialCode, hasDialList: dialOptions.length > 0 };
  const clientErrors: SignUpErrors = validateSignUp(values, phoneContext);

  /** Code de problème à afficher pour un champ : celui du serveur tant que le champ n'a pas été modifié, sinon le nôtre. */
  function problemFor(field: SignUpField): string | undefined {
    return serverCodes[field] ?? (touched[field] ? clientErrors[field] : undefined);
  }

  function messageFor(field: SignUpField): string | undefined {
    const problem = problemFor(field);
    return problem ? te(`field.${fieldMessageKey(field, problem)}`) : undefined;
  }

  function handleChange(field: SignUpField) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      setValues((current) => ({ ...current, [field]: value }));
      // Le champ est modifié : l'erreur renvoyée par le serveur pour l'ancienne valeur n'a plus de sens.
      setServerCodes((current) => {
        if (!(field in current)) return current;
        const next = { ...current };
        delete next[field];
        return next;
      });
    };
  }

  function handleBlur(field: SignUpField) {
    return () => setTouched((current) => ({ ...current, [field]: true }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Double clic : le verrou est posé avant tout `await` et avant le prochain rendu.
    if (submitLock.current) return;

    const found = validateSignUp(values, phoneContext);
    const firstInvalid = FIELD_ORDER.find((field) => found[field]);
    if (firstInvalid) {
      setTouched({
        fullName: true,
        email: true,
        phone: true,
        password: true,
        confirmPassword: true,
      });
      setFeedback({ kind: 'fixErrors' });
      document.getElementById(FIELD_IDS[firstInvalid])?.focus();
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setFeedback(null);

    try {
      // Le numéro envoyé est complet : « + », indicatif du pays choisi, numéro (le serveur le revalide).
      // La langue des écrans accompagne l'inscription : les e-mails du compte partiront dans cette langue.
      const result = await signUpAction({ ...values, phone: buildPhone(values.phone, dialCode), locale });
      if (result.ok) {
        // La page de vérification s'ouvre : le verrou reste posé jusqu'au changement de page.
        router.push('/verify-email');
        return;
      }
      if (result.error.code === 'VALIDATION') {
        setServerCodes(firstCodePerField(result.error));
        setTouched({
          fullName: true,
          email: true,
          phone: true,
          password: true,
          confirmPassword: true,
        });
      }
      setFeedback(feedbackFor(result.error));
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

      <Input
        id={FIELD_IDS.fullName}
        icon="user"
        label={t('fullName.label')}
        placeholder={t('fullName.placeholder')}
        autoComplete="name"
        required
        value={values.fullName}
        onChange={handleChange('fullName')}
        onBlur={handleBlur('fullName')}
        {...errorProps(messageFor('fullName'))}
      />

      <Input
        id={FIELD_IDS.email}
        type="email"
        inputMode="email"
        icon="mail"
        label={t('email.label')}
        placeholder={t('email.placeholder')}
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        required
        value={values.email}
        onChange={handleChange('email')}
        onBlur={handleBlur('email')}
        {...errorProps(messageFor('email'))}
      />

      <PhoneInput
        id={FIELD_IDS.phone}
        icon="phone"
        label={t('phone.label')}
        hint={dialOptions.length > 0 ? t('phone.hint') : t('phone.hintFallback')}
        placeholder={
          dialOptions.length > 0 ? t('phone.placeholder') : t('phone.placeholderFallback')
        }
        autoComplete="tel-national"
        dialOptions={dialOptions.map((option) => ({ value: option.iso2, label: option.label }))}
        dialValue={phoneCountry}
        onDialChange={(country) => {
          setPhoneCountry(country);
          // Un autre pays : l'erreur du serveur sur l'ancien numéro n'a plus de sens.
          setServerCodes((current) => {
            if (!('phone' in current)) return current;
            const next = { ...current };
            delete next.phone;
            return next;
          });
        }}
        dialLabel={t('phone.dialLabel')}
        dialPlaceholder={t('phone.dialPlaceholder')}
        value={values.phone}
        onChange={handleChange('phone')}
        onBlur={handleBlur('phone')}
        {...errorProps(messageFor('phone'))}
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
          onBlur={handleBlur('password')}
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
        onBlur={handleBlur('confirmPassword')}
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

      <Text tone="muted" className="text-center">
        {t('haveAccount')}{' '}
        <Link href="/login" className="font-bold text-green-700 underline">
          {t('signIn')}
        </Link>
      </Text>
    </form>
  );
}

/** Propriété `error` d'un champ, présente seulement s'il y a un message (exactOptionalPropertyTypes). */
function errorProps(message: string | undefined): { error?: string } {
  return message ? { error: message } : {};
}
