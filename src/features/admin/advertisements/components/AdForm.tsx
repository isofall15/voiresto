'use client';

import { useId, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { AD_PLACEMENTS, type AdPlacement } from '@/features/advertisements/services/placements';
import { TARGET_URL_MAX, parseTargetUrl } from '@/features/advertisements/services/target-url';
import { localeLabels, locales, type Locale } from '@/i18n/config';
import { useRouter } from '@/i18n/navigation';
import { SubmitFeedback } from '../../components/SubmitFeedback';
import { useAdminSubmit } from '../../components/use-admin-submit';
import { createAdAction, updateAdAction } from '../actions/save-ad';
import { AD_STATUSES, AD_TEXT_MAX, validAdText, type AdStatus } from '../services/ad-rules';

export type AdFormValues = {
  advertiserName: string;
  title: string;
  targetUrl: string;
  placement: AdPlacement;
  countryId: string;
  locale: Locale | '';
  startsOn: string;
  endsOn: string;
  status: AdStatus;
};

type AdFormProps = {
  /** Absent à la création. */
  adId?: string;
  initial: AdFormValues;
  countries: readonly { id: string; name: string }[];
};

type Errors = Partial<Record<'advertiserName' | 'title' | 'targetUrl' | 'endsOn', boolean>>;

/** Création ou modification d'une publicité. Le serveur et la base recontrôlent chaque valeur. */
export function AdForm({ adId, initial, countries }: AdFormProps) {
  const t = useTranslations('admin.ads');
  const id = useId();
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const { state, submit } = useAdminSubmit();

  const set = <K extends keyof AdFormValues>(key: K, value: AdFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  async function save(event: FormEvent) {
    event.preventDefault();
    const found: Errors = {
      advertiserName: !validAdText(values.advertiserName),
      title: !validAdText(values.title),
      targetUrl: parseTargetUrl(values.targetUrl) === null,
      endsOn: !values.startsOn || !values.endsOn || values.endsOn < values.startsOn,
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;

    const { status, countryId, locale, ...rest } = values;
    const fields = { ...rest, countryId: countryId || null, locale: locale || null };
    let created: string | null = null;
    await submit(async () => {
      if (adId) return updateAdAction({ ...fields, adId, status });
      const result = await createAdAction(fields);
      if (result.ok) created = result.data.id;
      return result;
    });
    if (created) router.push(`/admin/advertisements/${created}`);
  }

  return (
    <form onSubmit={save} noValidate aria-label={adId ? t('editLabel') : t('newAd')} className="flex flex-col gap-4">
      <Input
        id={`${id}-advertiser`}
        label={t('advertiserLabel')}
        maxLength={AD_TEXT_MAX}
        value={values.advertiserName}
        error={errors.advertiserName ? t('textError') : undefined}
        onChange={(event) => set('advertiserName', event.target.value)}
      />
      <Input
        id={`${id}-title`}
        label={t('titleLabel')}
        hint={t('titleHint')}
        maxLength={AD_TEXT_MAX}
        value={values.title}
        error={errors.title ? t('textError') : undefined}
        onChange={(event) => set('title', event.target.value)}
      />
      <Input
        id={`${id}-url`}
        type="url"
        inputMode="url"
        dir="ltr"
        label={t('urlLabel')}
        hint={t('urlHint')}
        maxLength={TARGET_URL_MAX}
        value={values.targetUrl}
        error={errors.targetUrl ? t('urlError') : undefined}
        onChange={(event) => set('targetUrl', event.target.value)}
      />
      <Select
        id={`${id}-placement`}
        label={t('placementLabel')}
        value={values.placement}
        onChange={(event) => set('placement', event.target.value as AdPlacement)}
      >
        {AD_PLACEMENTS.map((placement) => (
          <option key={placement} value={placement}>
            {t(`placements.${placement}`)}
          </option>
        ))}
      </Select>
      <div className="grid gap-4 md:grid-cols-2">
        <Select
          id={`${id}-country`}
          label={t('countryLabel')}
          value={values.countryId}
          onChange={(event) => set('countryId', event.target.value)}
        >
          <option value="">{t('allCountries')}</option>
          {countries.map((country) => (
            <option key={country.id} value={country.id}>
              {country.name}
            </option>
          ))}
        </Select>
        <Select
          id={`${id}-locale`}
          label={t('languageLabel')}
          value={values.locale}
          onChange={(event) => set('locale', event.target.value as Locale | '')}
        >
          <option value="">{t('allLanguages')}</option>
          {locales.map((code) => (
            <option key={code} value={code}>
              {localeLabels[code]}
            </option>
          ))}
        </Select>
        <Input
          id={`${id}-starts`}
          type="date"
          label={t('startsLabel')}
          value={values.startsOn}
          onChange={(event) => set('startsOn', event.target.value)}
        />
        <Input
          id={`${id}-ends`}
          type="date"
          label={t('endsLabel')}
          value={values.endsOn}
          error={errors.endsOn ? t('periodError') : undefined}
          onChange={(event) => set('endsOn', event.target.value)}
        />
      </div>
      {adId ? (
        <Select
          id={`${id}-status`}
          label={t('statusLabel')}
          hint={t('statusHint')}
          value={values.status}
          onChange={(event) => set('status', event.target.value as AdStatus)}
        >
          {AD_STATUSES.map((status) => (
            <option key={status} value={status}>
              {t(`status.${status}`)}
            </option>
          ))}
        </Select>
      ) : null}
      <SubmitFeedback state={state} doneMessage={t('saved')} />
      <Button type="submit" icon="check" fullWidth disabled={!state.hydrated} loading={state.pending} loadingLabel={adId ? t('save') : t('create')}>
        {adId ? t('save') : t('create')}
      </Button>
    </form>
  );
}
