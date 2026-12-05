'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { FormFeedbackAlert } from '@/features/auth/components/FormFeedbackAlert';
import { feedbackFor, firstCodePerField, type FormFeedback } from '@/features/auth/services/action-feedback';
import { GeoPointInput, readGeoPoint, type GeoPointValue } from '@/features/geography/components/GeoPointInput';
import { GeoSelect, type GeoSelectState, type GeoSelectValue } from '@/features/geography/components/GeoSelect';
import type { GeoCountry } from '@/features/geography/types/geography';
import type { DialOption } from '@/features/profile/services/split-phone';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import type { IconName } from '@/components/ui/icon-data';
import { Input } from '@/components/ui/Input';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { Select } from '@/components/ui/Select';
import { Text } from '@/components/ui/Text';
import { Textarea } from '@/components/ui/Textarea';
import { getDirection, isSupportedLocale, localeLabels, locales, type Locale } from '@/i18n/config';
import { useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils/cn';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { createRestaurantAction } from '../actions/create-restaurant';
import { deleteRestaurantDraftAction, saveRestaurantDraftAction } from '../actions/restaurant-draft';
import { updateRestaurantAction } from '../actions/update-restaurant';
import {
  nationalDigits,
  stepOfServerField,
  toDraftData,
  validateStep,
  type WizardField,
  type WizardProblem,
} from '../services/wizard-rules';
import {
  EMPTY_FORM_VALUES,
  WIZARD_STEPS,
  type RestaurantFormValues,
  type WizardStep,
} from '../types/restaurant';

export type WizardMode =
  | { kind: 'create'; draft: { step: WizardStep; values: RestaurantFormValues } | null }
  | { kind: 'edit'; restaurantId: string; initial: RestaurantFormValues };

type RestaurantWizardProps = {
  locale: Locale;
  countries: readonly GeoCountry[];
  /** Pays et indicatifs (lus dans la table `countries`) ; liste vide : le numéro n'est pas utilisable, l'étape 2 le signale. */
  dialOptions: readonly DialOption[];
  mode: WizardMode;
};

const STEP_ICONS: Record<WizardStep, IconName> = {
  1: 'restaurant',
  2: 'phone',
  3: 'location',
  4: 'location',
};
const STEP_KEYS: Record<WizardStep, 'identity' | 'contact' | 'place' | 'position'> = {
  1: 'identity',
  2: 'contact',
  3: 'place',
  4: 'position',
};

/**
 * Assistant de création et de modification d'un restaurant, en QUATRE étapes courtes : (1) identité, (2) contact (indicatif,
 * numéro de téléphone et WhatsApp), (3) lieu (cascade géographique, ville ou village, quartier), (4) position GPS. Un indicateur
 * de progression montre où l'on en est ; en création, les réponses sont ENREGISTRÉES en brouillon à chaque étape (reprise à la
 * visite suivante). Peu de texte, pictogrammes, grands boutons.
 *
 * La validation du navigateur n'est qu'un confort : le serveur exige tous les champs obligatoires du cahier (partie 4.2) et
 * revalide la chaîne géographique. Ses erreurs ramènent la personne à l'étape concernée.
 */
export function RestaurantWizard({ locale, countries, dialOptions, mode }: RestaurantWizardProps) {
  const t = useTranslations('manageRestaurants.wizard');
  const te = useTranslations('manageRestaurants.errors');
  const router = useRouter();
  const hydrated = useIsHydrated();

  const startValues = mode.kind === 'create' ? (mode.draft?.values ?? EMPTY_FORM_VALUES) : mode.initial;
  const [step, setStep] = useState<WizardStep>(mode.kind === 'create' ? (mode.draft?.step ?? 1) : 1);
  const [values, setValues] = useState<RestaurantFormValues>(startValues);
  const [geoState, setGeoState] = useState<GeoSelectState>({ complete: values.countryId !== '', loading: false });
  const [shown, setShown] = useState<Partial<Record<WizardField, boolean>>>({});
  const [serverCodes, setServerCodes] = useState<Record<string, string>>({});
  const [warnings, setWarnings] = useState<readonly ('outside_country' | 'maybe_swapped')[]>([]);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [resumed, setResumed] = useState(mode.kind === 'create' && mode.draft !== null);
  const [submitting, setSubmitting] = useState(false);
  const [pointInvalid, setPointInvalid] = useState(false);
  const submitLock = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const mounted = useRef(false);
  // Clé de remontage de la cascade : « Recommencer » repart d'une liste vide.
  const [geoKey, setGeoKey] = useState(0);

  const dialCode = dialOptions.find((option) => option.iso2 === values.phoneCountry)?.dialCode ?? '';
  // Langue des textes saisis : celle de la page est proposée tant que rien d'autre n'est choisi.
  const textLocale: Locale = values.primaryLocale ?? locale;
  const point: GeoPointValue = { latitude: values.latitude, longitude: values.longitude };

  // Le titre de l'étape reçoit le focus à chaque changement d'étape (lecteurs d'écran, clavier), pas au premier affichage.
  useEffect(() => {
    if (mounted.current) headingRef.current?.focus();
    mounted.current = true;
  }, [step]);

  function update(patch: Partial<RestaurantFormValues>) {
    setValues((current) => ({ ...current, ...patch }));
    setFeedback(null);
  }

  function clearServerCode(...fields: string[]) {
    setServerCodes((current) => {
      if (!fields.some((field) => field in current)) return current;
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });
  }

  function problemsFor(target: WizardStep) {
    return validateStep(target, values, { dialCode, locationComplete: geoState.complete && !geoState.loading });
  }

  function messageFor(field: WizardField, serverField?: string): string | undefined {
    const server = serverField ? serverCodes[serverField] : undefined;
    const client = shown[field] ? problemsFor(stepForField(field))[field] : undefined;
    const problem = server ?? client;
    return problem ? te(errorKey(problem)) : undefined;
  }

  /** Point GPS : ce que l'on peut dire avant l'envoi. */
  function pointCodes(): { latitude?: string; longitude?: string } {
    const codes: { latitude?: string; longitude?: string } = {};
    if (serverCodes.latitude) codes.latitude = serverCodes.latitude;
    if (serverCodes.longitude) codes.longitude = serverCodes.longitude;
    if (pointInvalid && !codes.latitude) codes.latitude = 'invalid_decimal';
    return codes;
  }

  function saveDraft(nextStep: WizardStep) {
    if (mode.kind !== 'create') return;
    // Au mieux : un échec (réseau, limite) ne gêne jamais la saisie ; le brouillon suivant réessaiera.
    void saveRestaurantDraftAction({ step: nextStep, data: toDraftData(values) }).catch(() => undefined);
  }

  function goNext() {
    const problems = problemsFor(step);
    if (Object.keys(problems).length > 0) {
      setShown((current) => ({ ...current, ...Object.fromEntries(Object.keys(problems).map((key) => [key, true])) }));
      const first = Object.keys(problems)[0];
      if (first) document.getElementById(FIELD_IDS[first as WizardField])?.focus();
      return;
    }
    const next = Math.min(4, step + 1) as WizardStep;
    saveDraft(next);
    setStep(next);
  }

  function goBack() {
    setStep(Math.max(1, step - 1) as WizardStep);
  }

  async function restart() {
    setResumed(false);
    setValues(EMPTY_FORM_VALUES);
    setStep(1);
    setShown({});
    setServerCodes({});
    setGeoState({ complete: false, loading: false });
    setGeoKey((key) => key + 1);
    await deleteRestaurantDraftAction({}).catch(() => undefined);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < 4) {
      goNext();
      return;
    }
    // Double clic : le verrou est posé avant tout `await` et avant le prochain rendu.
    if (submitLock.current) return;

    // Toutes les étapes sont revérifiées ; la première qui a un problème est ouverte.
    for (const target of [1, 2, 3] as const) {
      const problems = problemsFor(target);
      if (Object.keys(problems).length > 0) {
        setShown((current) => ({ ...current, ...Object.fromEntries(Object.keys(problems).map((key) => [key, true])) }));
        setStep(target);
        return;
      }
    }
    const parsedPoint = readGeoPoint(point);
    if (!parsedPoint) {
      setPointInvalid(true);
      return;
    }
    setPointInvalid(false);

    submitLock.current = true;
    setSubmitting(true);
    setFeedback(null);
    setServerCodes({});

    try {
      const fields = {
        name: values.name,
        description: values.description,
        primaryLocale: textLocale,
        phoneCountryCode: dialCode,
        phoneNumber: nationalDigits(values.phoneNumber),
        countryId: values.countryId,
        unitIds: values.unitIds,
        manualLocality: values.manualLocality,
        neighborhood: values.neighborhood,
        latitude: parsedPoint.latitude,
        longitude: parsedPoint.longitude,
      };
      const result =
        mode.kind === 'create'
          ? await createRestaurantAction(fields)
          : await updateRestaurantAction({ restaurantId: mode.restaurantId, ...fields });

      if (result.ok) {
        setWarnings(result.data.warnings);
        router.push(`/dashboard/restaurants/${result.data.restaurantId}`);
        // La navigation est en cours : le bouton reste inactif pour éviter un second envoi.
        return;
      }
      if (result.error.code === 'VALIDATION') {
        const codes = firstCodePerField(result.error);
        setServerCodes(codes);
        const first = Object.keys(codes)[0];
        if (first) setStep(stepOfServerField(first));
      }
      setFeedback(feedbackFor(result.error));
    } catch {
      // Connexion perdue pendant l'envoi : la saisie est conservée, l'utilisateur peut réessayer.
      setFeedback({ kind: 'offline' });
    }
    submitLock.current = false;
    setSubmitting(false);
  }

  const geoErrors: Record<string, string> = {};
  for (const [field, code] of Object.entries(serverCodes)) {
    if (field === 'countryId' || field === 'manualLocality' || field.startsWith('unitIds') || field.startsWith('level.')) {
      geoErrors[field] = code;
    }
  }
  const levelsProblem = shown.countryId ? problemsFor(3).countryId : undefined;

  return (
    <form onSubmit={handleSubmit} method="post" noValidate className="flex flex-col gap-6">
      <Progress
        ready={hydrated}
        step={step}
        label={t('progress', { current: step, total: WIZARD_STEPS.length })}
        names={WIZARD_STEPS.map((item) => t(`steps.${STEP_KEYS[item]}`))}
        onSelect={mode.kind === 'edit' ? setStep : undefined}
      />

      {resumed ? (
        <Alert tone="info">
          <span className="flex flex-wrap items-center gap-3">
            {t('draftResumed')}
            <Button variant="outline" onClick={() => void restart()} disabled={!hydrated}>
              {t('restart')}
            </Button>
          </span>
        </Alert>
      ) : null}
      {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}

      <div className="flex items-center gap-3">
        <Icon name={STEP_ICONS[step]} size="xl" className="text-green-700" />
        <Heading level={2} ref={headingRef} tabIndex={-1}>
          {t(`steps.${STEP_KEYS[step]}`)}
        </Heading>
      </div>

      {step === 1 ? (
        <div className="flex flex-col gap-5">
          <Input
            id={FIELD_IDS.name}
            icon="restaurant"
            label={t('name.label')}
            placeholder={t('name.placeholder')}
            autoComplete="organization"
            required
            value={values.name}
            onChange={(event) => {
              update({ name: event.target.value });
              clearServerCode('name');
            }}
            onBlur={() => setShown((current) => ({ ...current, name: true }))}
            {...errorProps(messageFor('name', 'name'))}
          />
          <Select
            id="restaurant-text-language"
            label={t('textLanguage.label')}
            hint={t('textLanguage.hint')}
            value={textLocale}
            onChange={(event) => {
              if (isSupportedLocale(event.target.value)) update({ primaryLocale: event.target.value });
            }}
          >
            {locales.map((code) => (
              <option key={code} value={code} lang={code}>
                {localeLabels[code]}
              </option>
            ))}
          </Select>
          <Textarea
            id={FIELD_IDS.description}
            label={t('description.label')}
            hint={t('description.hint')}
            lang={textLocale}
            dir={getDirection(textLocale)}
            value={values.description}
            onChange={(event) => {
              update({ description: event.target.value });
              clearServerCode('description');
            }}
            onBlur={() => setShown((current) => ({ ...current, description: true }))}
            {...errorProps(messageFor('description', 'description'))}
          />
        </div>
      ) : null}

      {step === 2 ? (
        <div className="flex flex-col gap-5">
          <PhoneInput
            id={FIELD_IDS.phone}
            icon="whatsapp"
            label={t('phone.label')}
            hint={t('phone.hint')}
            placeholder={t('phone.placeholder')}
            autoComplete="tel-national"
            required
            dialOptions={dialOptions.map((option) => ({ value: option.iso2, label: option.label }))}
            dialValue={values.phoneCountry}
            onDialChange={(country) => {
              update({ phoneCountry: country });
              clearServerCode('phoneCountryCode', 'phoneNumber');
            }}
            dialLabel={t('phone.dialLabel')}
            dialPlaceholder={t('phone.dialPlaceholder')}
            value={values.phoneNumber}
            onChange={(event) => {
              update({ phoneNumber: event.target.value });
              clearServerCode('phoneCountryCode', 'phoneNumber');
            }}
            onBlur={() => setShown((current) => ({ ...current, phone: true }))}
            {...errorProps(
              serverCodes.phoneNumber || serverCodes.phoneCountryCode
                ? te(errorKey(phoneServerProblem(serverCodes)))
                : messageFor('phone'),
            )}
          />
        </div>
      ) : null}

      {step === 3 ? (
        <div className="flex flex-col gap-5">
          <GeoSelect
            key={geoKey}
            locale={locale}
            countries={countries}
            initialValue={{
              countryId: values.countryId,
              unitIds: values.unitIds,
              manualLocality: values.manualLocality,
            }}
            onChange={(selection: GeoSelectValue, state: GeoSelectState) => {
              setGeoState(state);
              setValues((current) =>
                current.countryId === selection.countryId &&
                current.manualLocality === selection.manualLocality &&
                current.unitIds.join(',') === selection.unitIds.join(',')
                  ? current
                  : {
                      ...current,
                      countryId: selection.countryId,
                      unitIds: selection.unitIds,
                      manualLocality: selection.manualLocality,
                    },
              );
            }}
            errors={geoErrors}
            disabled={submitting}
          />
          {levelsProblem ? <Alert tone="error">{te(errorKey(levelsProblem))}</Alert> : null}
          <Input
            id={FIELD_IDS.neighborhood}
            icon="location"
            label={t('neighborhood.label')}
            placeholder={t('neighborhood.placeholder')}
            required
            value={values.neighborhood}
            onChange={(event) => {
              update({ neighborhood: event.target.value });
              clearServerCode('neighborhood');
            }}
            onBlur={() => setShown((current) => ({ ...current, neighborhood: true }))}
            {...errorProps(messageFor('neighborhood', 'neighborhood'))}
          />
        </div>
      ) : null}

      {step === 4 ? (
        <GeoPointInput
          value={point}
          onChange={(next) => {
            update({ latitude: next.latitude, longitude: next.longitude });
            clearServerCode('latitude', 'longitude');
            setPointInvalid(false);
          }}
          errors={pointCodes()}
          warnings={warnings}
          disabled={submitting}
        />
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        {step > 1 ? (
          <Button variant="outline" icon="arrowBack" onClick={goBack} disabled={submitting}>
            {t('back')}
          </Button>
        ) : (
          <span />
        )}
        {step < 4 ? (
          <Button type="submit" icon="arrowForward" disabled={!hydrated}>
            {t('next')}
          </Button>
        ) : (
          <Button
            type="submit"
            icon="check"
            disabled={!hydrated}
            loading={submitting}
            loadingLabel={t('saving')}
          >
            {t('save')}
          </Button>
        )}
      </div>
    </form>
  );
}

const FIELD_IDS: Record<WizardField, string> = {
  name: 'restaurant-name',
  description: 'restaurant-description',
  phone: 'restaurant-phone',
  countryId: 'geo-country',
  neighborhood: 'restaurant-neighborhood',
};

function stepForField(field: WizardField): WizardStep {
  if (field === 'name' || field === 'description') return 1;
  if (field === 'phone') return 2;
  return 3;
}

/** Clé de traduction d'un problème (`manageRestaurants.errors.*`). */
function errorKey(
  problem: WizardProblem | string,
): 'required' | 'tooLong' | 'invalid' | 'phoneInvalid' | 'phoneDialRequired' | 'levelsIncomplete' {
  switch (problem) {
    case 'required':
    case 'too_small':
    case 'invalid_type':
      return 'required';
    case 'too_long':
    case 'too_big':
      return 'tooLong';
    case 'invalid_phone':
    case 'total_length':
      return 'phoneInvalid';
    case 'phone_dial_required':
      return 'phoneDialRequired';
    case 'levels_incomplete':
      return 'levelsIncomplete';
    default:
      return 'invalid';
  }
}

/** Le numéro refusé par le serveur : indicatif ou numéro. */
function phoneServerProblem(codes: Record<string, string>): string {
  return codes.phoneNumber ?? 'invalid_phone';
}

/** Propriété `error` d'un champ, présente seulement s'il y a un message (exactOptionalPropertyTypes). */
function errorProps(message: string | undefined): { error?: string } {
  return message ? { error: message } : {};
}

type ProgressProps = {
  step: WizardStep;
  label: string;
  names: readonly string[];
  /** Modification : chaque pastille mène à son étape. Création : parcours linéaire, pastilles non cliquables. */
  onSelect: ((step: WizardStep) => void) | undefined;
  /** Faux tant que la page n'est pas prête : les pastilles restent inactives. */
  ready: boolean;
};

/** Indicateur de progression : une pastille par étape (numéro et couleur), jamais la couleur seule ; l'étape courante est annoncée. */
function Progress({ step, label, names, onSelect, ready }: ProgressProps) {
  return (
    <nav aria-label={label} className="flex flex-col gap-2">
      <Text className="font-bold" aria-live="polite">
        {label}
      </Text>
      <ol className="flex items-center gap-3">
        {WIZARD_STEPS.map((item) => {
          const done = item < step;
          const current = item === step;
          const classes = cn(
            'flex size-12 items-center justify-center rounded-full border-2 text-lg font-bold',
            current && 'border-green-700 bg-green-700 text-white',
            done && 'border-green-700 bg-green-50 text-green-900',
            !current && !done && 'border-line bg-white text-ink-muted',
          );
          const content = done ? <Icon name="check" /> : <span aria-hidden="true">{item}</span>;
          return (
            <li key={item} className="flex">
              {onSelect ? (
                <button
                  type="button"
                  disabled={!ready}
                  className={classes}
                  aria-label={names[item - 1]}
                  aria-current={current ? 'step' : undefined}
                  onClick={() => onSelect(item)}
                >
                  {content}
                </button>
              ) : (
                <span className={classes} aria-current={current ? 'step' : undefined}>
                  {content}
                  <span className="sr-only">{names[item - 1]}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
