'use client';

import { useId, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { HIERARCHY_LEVELS, type HierarchyLevel } from '@/features/geography/types/geography';
import { localeLabels, locales, type Locale } from '@/i18n/config';
import { SubmitFeedback } from '../../components/SubmitFeedback';
import { useAdminSubmit } from '../../components/use-admin-submit';
import { saveLevelAction } from '../actions/update-areas';
import { saveCountryNamesAction } from '../actions/update-country';
import type { AdminLevel } from '../queries/get-geography';
import { NAME_MAX, countryNamesSchema, levelSchema } from '../schemas/geography';

type Texts = Partial<Record<Locale, string>>;

const initial = (texts: Texts) =>
  Object.fromEntries(locales.map((code) => [code, texts[code] ?? ''])) as Record<Locale, string>;

type LanguageFieldsProps = {
  idPrefix: string;
  label: (language: string) => string;
  values: Record<Locale, string>;
  onChange: (values: Record<Locale, string>) => void;
  maxLength: number;
  error: string | undefined;
};

/** Un champ par langue, chacun dans son sens d'écriture. L'erreur du groupe est portée par le premier champ. */
function LanguageFields({ idPrefix, label, values, onChange, maxLength, error }: LanguageFieldsProps) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {locales.map((code, index) => (
        <Input
          key={code}
          id={`${idPrefix}-${code}`}
          label={label(localeLabels[code])}
          lang={code}
          dir={code === 'ar' ? 'rtl' : 'ltr'}
          maxLength={maxLength}
          value={values[code]}
          error={index === 0 ? error : undefined}
          onChange={(event) => onChange({ ...values, [code]: event.target.value })}
        />
      ))}
    </div>
  );
}

/** Noms du pays dans les cinq langues. */
export function CountryNamesForm({ countryId, names }: { countryId: string; names: Texts }) {
  const t = useTranslations('admin.geography');
  const id = useId();
  const [values, setValues] = useState(() => initial(names));
  const [invalid, setInvalid] = useState(false);
  const { state, submit } = useAdminSubmit();

  function save(event: FormEvent) {
    event.preventDefault();
    const input = { countryId, names: values };
    const valid = countryNamesSchema.safeParse(input).success;
    setInvalid(!valid);
    if (valid) void submit(() => saveCountryNamesAction(input));
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-3">
      <LanguageFields
        idPrefix={`${id}-name`}
        label={(language) => t('nameFor', { language })}
        values={values}
        onChange={setValues}
        maxLength={NAME_MAX.country}
        error={invalid ? t('namesError') : undefined}
      />
      <SubmitFeedback state={state} doneMessage={t('saved')} />
      <Button type="submit" icon="check" fullWidth disabled={!state.hydrated} loading={state.pending} loadingLabel={t('saveNames')}>
        {t('saveNames')}
      </Button>
    </form>
  );
}

/** Libellés d'un niveau, correspondance avec la hiérarchie de la plateforme et caractère obligatoire. */
export function LevelForm({ countryId, level }: { countryId: string; level: AdminLevel }) {
  const t = useTranslations('admin.geography');
  const id = useId();
  const [labels, setLabels] = useState(() => initial(level.labels));
  const [hierarchy, setHierarchy] = useState<HierarchyLevel | ''>(level.hierarchyLevel ?? '');
  const [required, setRequired] = useState(level.isRequired);
  const [invalid, setInvalid] = useState(false);
  const { state, submit } = useAdminSubmit();

  function save(event: FormEvent) {
    event.preventDefault();
    const input = {
      countryId,
      levelId: level.id,
      labels: Object.fromEntries(Object.entries(labels).filter(([, value]) => value.trim() !== '')) as Texts,
      hierarchyLevel: hierarchy === '' ? null : hierarchy,
      isRequired: required,
    };
    const valid = levelSchema.safeParse(input).success;
    setInvalid(!valid);
    if (valid) void submit(() => saveLevelAction(input));
  }

  return (
    <Card>
      <CardBody>
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-3">
            <legend className="text-lg font-semibold text-ink">{t('levelLegend', { depth: level.depth })}</legend>
            <LanguageFields
              idPrefix={`${id}-label`}
              label={(language) => t('labelFor', { language })}
              values={labels}
              onChange={setLabels}
              maxLength={NAME_MAX.level}
              error={invalid ? t('labelsError') : undefined}
            />
            <Select
              id={`${id}-hierarchy`}
              label={t('hierarchyLabel')}
              value={hierarchy}
              onChange={(event) => setHierarchy(event.target.value as HierarchyLevel | '')}
            >
              <option value="">{t('hierarchyNone')}</option>
              {HIERARCHY_LEVELS.map((value) => (
                <option key={value} value={value}>
                  {t(`hierarchy.${value}`)}
                </option>
              ))}
            </Select>
            <Checkbox
              id={`${id}-required`}
              label={t('required')}
              checked={required}
              onChange={(event) => setRequired(event.target.checked)}
            />
          </fieldset>
          <SubmitFeedback state={state} doneMessage={t('saved')} />
          <Button type="submit" icon="check" fullWidth disabled={!state.hydrated} loading={state.pending} loadingLabel={t('saveLevel')}>
            {t('saveLevel')}
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}
