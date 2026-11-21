'use client';

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { Select } from '@/components/ui/Select';
import { localeLabels, locales, type Locale } from '@/i18n/config';
import { useRouter } from '@/i18n/navigation';
import { feedbackFor, firstCodePerField, type FormFeedback } from '@/features/auth/services/action-feedback';
import { fieldMessageKey } from '@/features/auth/services/field-messages';
import { FormFeedbackAlert } from '@/features/auth/components/FormFeedbackAlert';
import {
  buildPhone,
  validateFullName,
  validatePhone,
  type FieldProblem,
  type PhoneContext,
} from '@/lib/validation/client-field-rules';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { updateProfileAction } from '../actions/update-profile';
import { splitPhone, type DialOption } from '../services/split-phone';

type ProfileField = 'fullName' | 'phone';

const FIELD_IDS: Record<ProfileField, string> = {
  fullName: 'profile-full-name',
  phone: 'profile-phone',
};

type ProfileFormProps = {
  /** Profil actuel du titulaire (lu par le serveur avec son propre client : la RLS ne lui renvoie que sa ligne). */
  initial: { fullName: string; email: string; phone: string | null; preferredLocale: Locale };
  /** Pays et indicatifs lus dans la table `countries` ; liste vide : le numéro se tape avec son « + ». */
  dialOptions: readonly DialOption[];
};

/**
 * Formulaire « Mon profil » : nom, téléphone (liste de pays puis numéro, comme à l'inscription) et langue préférée ; l'adresse
 * e-mail s'affiche mais ne se modifie pas ici. Validation instantanée pour le confort ; la référence reste le serveur
 * (schéma strict de `updateProfileAction`), dont les erreurs de champ s'affichent de la même façon.
 *
 * Même protections que les autres formulaires : verrou posé de façon synchrone contre le double clic, bouton inactif tant que
 * la page n'est pas hydratée, message clair si la connexion est perdue (la saisie est conservée).
 */
export function ProfileForm({ initial, dialOptions }: ProfileFormProps) {
  const t = useTranslations('profile');
  const te = useTranslations('auth.errors');
  const router = useRouter();

  const start = splitPhone(initial.phone, dialOptions);
  const [fullName, setFullName] = useState(initial.fullName);
  const [phone, setPhone] = useState(start.national);
  const [phoneCountry, setPhoneCountry] = useState(start.iso2);
  const [preferredLocale, setPreferredLocale] = useState<Locale>(initial.preferredLocale);
  const [touched, setTouched] = useState<Partial<Record<ProfileField, boolean>>>({});
  const [serverCodes, setServerCodes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const hydrated = useIsHydrated();

  const dialCode = dialOptions.find((option) => option.iso2 === phoneCountry)?.dialCode ?? '';
  const phoneContext: PhoneContext = { dialCode, hasDialList: dialOptions.length > 0 };
  const clientErrors: Partial<Record<ProfileField, FieldProblem>> = {};
  const nameProblem = validateFullName(fullName);
  if (nameProblem) clientErrors.fullName = nameProblem;
  const phoneProblem = validatePhone(phone, phoneContext);
  if (phoneProblem) clientErrors.phone = phoneProblem;

  function messageFor(field: ProfileField): string | undefined {
    const problem = serverCodes[field] ?? (touched[field] ? clientErrors[field] : undefined);
    return problem ? te(`field.${fieldMessageKey(field, problem)}`) : undefined;
  }

  /** Une modification : l'erreur du serveur sur l'ancienne valeur n'a plus de sens, la confirmation non plus. */
  function edited(field: ProfileField) {
    setSaved(false);
    setServerCodes((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Double clic : le verrou est posé avant tout `await` et avant le prochain rendu.
    if (submitLock.current) return;

    const firstInvalid = (['fullName', 'phone'] as const).find((field) => clientErrors[field]);
    if (firstInvalid) {
      setTouched({ fullName: true, phone: true });
      setFeedback({ kind: 'fixErrors' });
      document.getElementById(FIELD_IDS[firstInvalid])?.focus();
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setFeedback(null);
    setSaved(false);

    try {
      const result = await updateProfileAction({
        fullName,
        phone: buildPhone(phone, dialCode),
        preferredLocale,
      });
      if (result.ok) {
        setSaved(true);
        // Les données du serveur (nom affiché ailleurs dans l'espace) sont relues.
        router.refresh();
      } else {
        if (result.error.code === 'VALIDATION') {
          setServerCodes(firstCodePerField(result.error));
          setTouched({ fullName: true, phone: true });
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
      {saved ? <Alert tone="success">{t('saved')}</Alert> : null}
      {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}

      <Input
        id={FIELD_IDS.fullName}
        icon="user"
        label={t('fullName.label')}
        placeholder={t('fullName.placeholder')}
        autoComplete="name"
        required
        value={fullName}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          setFullName(event.target.value);
          edited('fullName');
        }}
        onBlur={() => setTouched((current) => ({ ...current, fullName: true }))}
        {...errorProps(messageFor('fullName'))}
      />

      <Input
        id="profile-email"
        type="email"
        icon="mail"
        label={t('email.label')}
        hint={t('email.hint')}
        value={initial.email}
        readOnly
        autoComplete="email"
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
          edited('phone');
        }}
        dialLabel={t('phone.dialLabel')}
        dialPlaceholder={t('phone.dialPlaceholder')}
        value={phone}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          setPhone(event.target.value);
          edited('phone');
        }}
        onBlur={() => setTouched((current) => ({ ...current, phone: true }))}
        {...errorProps(messageFor('phone'))}
      />

      <Select
        id="profile-preferred-locale"
        label={t('preferredLocale.label')}
        hint={t('preferredLocale.hint')}
        value={preferredLocale}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => {
          setPreferredLocale(event.target.value as Locale);
          setSaved(false);
        }}
      >
        {locales.map((locale) => (
          <option key={locale} value={locale}>
            {localeLabels[locale]}
          </option>
        ))}
      </Select>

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
  );
}

/** Propriété `error` d'un champ, présente seulement s'il y a un message (exactOptionalPropertyTypes). */
function errorProps(message: string | undefined): { error?: string } {
  return message ? { error: message } : {};
}
