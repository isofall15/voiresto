'use client';

import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { SubmitFeedback } from '../../components/SubmitFeedback';
import { useAdminSubmit } from '../../components/use-admin-submit';
import { saveSettingAction } from '../actions/save-setting';
import {
  MAX_PHOTOS,
  REMINDER_DAY,
  SPONSORED_RADIUS,
  saveSettingSchema,
  type PlatformSettings,
  type SaveSettingInput,
} from '../schemas/platform-settings';

type SettingFormProps = {
  legend: string;
  /** Valeur à envoyer, lue du formulaire au moment de l'envoi. */
  read: () => SaveSettingInput;
  error: string;
  children: (describedError: string | undefined) => ReactNode;
};

/** Un paramètre, un formulaire, un bouton : la valeur est contrôlée ici, puis par le serveur et la base. */
function SettingForm({ legend, read, error, children }: SettingFormProps) {
  const t = useTranslations('admin.settings');
  const { state, submit } = useAdminSubmit();
  const [invalid, setInvalid] = useState(false);

  function save(event: FormEvent) {
    event.preventDefault();
    const input = read();
    if (!saveSettingSchema.safeParse(input).success) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    void submit(() => saveSettingAction(input));
  }

  return (
    <Card>
      <CardBody>
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <fieldset className="flex flex-col gap-3">
            <legend className="text-lg font-semibold text-ink">{legend}</legend>
            {children(invalid ? error : undefined)}
          </fieldset>
          <SubmitFeedback state={state} doneMessage={t('saved')} />
          <Button type="submit" icon="check" fullWidth disabled={!state.hydrated} loading={state.pending} loadingLabel={t('save')}>
            {t('save')}
          </Button>
        </form>
      </CardBody>
    </Card>
  );
}

/** Rayon des sponsorisés, photos par restaurant et jours des rappels. */
export function SettingForms({ settings }: { settings: PlatformSettings }) {
  const t = useTranslations('admin.settings');
  const id = useId();
  const [radius, setRadius] = useState(String(settings.radiusKm));
  const [photos, setPhotos] = useState(String(settings.maxPhotos));
  const [days, setDays] = useState(() =>
    Array.from({ length: REMINDER_DAY.count }, (_, index) => String(settings.reminderDays[index] ?? '')),
  );

  // Un champ vide ne vaut pas zéro : « NaN » est refusé par le schéma.
  const number = (value: string) => (value.trim() === '' ? Number.NaN : Number(value));

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <SettingForm
        legend={t('radiusTitle')}
        error={t('radiusError', SPONSORED_RADIUS)}
        read={() => ({ key: 'sponsored.radius_km', value: number(radius) })}
      >
        {(error) => (
          <Input
            id={`${id}-radius`}
            type="number"
            inputMode="numeric"
            min={SPONSORED_RADIUS.min}
            max={SPONSORED_RADIUS.max}
            label={t('radiusLabel')}
            hint={t('radiusHint')}
            error={error}
            value={radius}
            onChange={(event) => setRadius(event.target.value)}
          />
        )}
      </SettingForm>

      <SettingForm
        legend={t('photosTitle')}
        error={t('photosError', MAX_PHOTOS)}
        read={() => ({ key: 'photos.max_per_restaurant', value: number(photos) })}
      >
        {(error) => (
          <Input
            id={`${id}-photos`}
            type="number"
            inputMode="numeric"
            min={MAX_PHOTOS.min}
            max={MAX_PHOTOS.max}
            label={t('photosLabel')}
            hint={t('photosHint')}
            error={error}
            value={photos}
            onChange={(event) => setPhotos(event.target.value)}
          />
        )}
      </SettingForm>

      <SettingForm
        legend={t('remindersTitle')}
        error={t('remindersError', REMINDER_DAY)}
        read={() => ({
          key: 'reminders.days_before',
          value: days.filter((day) => day.trim() !== '').map(number),
        })}
      >
        {(error) => (
          <>
            {days.map((day, index) => (
              <Input
                key={index}
                id={`${id}-day-${index}`}
                type="number"
                inputMode="numeric"
                min={REMINDER_DAY.min}
                max={REMINDER_DAY.max}
                label={t('reminderLabel', { rank: index + 1 })}
                hint={index === 0 ? t('remindersHint') : undefined}
                error={index === 0 ? error : undefined}
                value={day}
                onChange={(event) =>
                  setDays((current) => current.map((value, i) => (i === index ? event.target.value : value)))
                }
              />
            ))}
          </>
        )}
      </SettingForm>
    </div>
  );
}
