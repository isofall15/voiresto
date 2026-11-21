'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import {
  feedbackFor,
  firstCodePerField,
  type FormFeedback,
} from '@/features/auth/services/action-feedback';
import { FormFeedbackAlert } from '@/features/auth/components/FormFeedbackAlert';
import { validateLocationAction } from '../actions/validate-location';
import type { GeoCountry, GeoPointWarning } from '../types/geography';
import { GeoPointInput, readGeoPoint, type GeoPointValue } from './GeoPointInput';
import { GeoSelect, type GeoSelectValue } from './GeoSelect';

type GeoLocationDemoProps = { locale: Locale; countries: readonly GeoCountry[] };

/**
 * Page de CONTRÔLE de l'emplacement : assemble les deux composants du prompt 13 (cascade géographique et position GPS) et
 * envoie le tout à la validation serveur. Elle ne sert qu'aux tests de parcours et à la recette en environnement local ; le
 * formulaire de création d'un restaurant (prompt 14) assemblera les mêmes composants.
 */
export function GeoLocationDemo({ locale, countries }: GeoLocationDemoProps) {
  const t = useTranslations('geography.demo');
  const hydrated = useIsHydrated();
  const [selection, setSelection] = useState<GeoSelectValue>({
    countryId: '',
    unitIds: [],
    manualLocality: '',
  });
  const [point, setPoint] = useState<GeoPointValue>({ latitude: '', longitude: '' });
  const [fieldCodes, setFieldCodes] = useState<Record<string, string>>({});
  const [warnings, setWarnings] = useState<GeoPointWarning[]>([]);
  const [valid, setValid] = useState<{ manualLocalityFlagged: boolean } | null>(null);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    setValid(null);
    setWarnings([]);
    setFeedback(null);

    const parsed = readGeoPoint(point);
    if (!parsed) {
      setFieldCodes({ latitude: 'invalid_decimal' });
      setFeedback({ kind: 'fixErrors' });
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setFieldCodes({});
    try {
      const result = await validateLocationAction({
        countryId: selection.countryId,
        unitIds: selection.unitIds,
        manualLocality: selection.manualLocality === '' ? null : selection.manualLocality,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
      });
      if (result.ok) {
        setValid({ manualLocalityFlagged: result.data.manualLocalityFlagged });
        setWarnings(result.data.warnings);
      } else {
        if (result.error.code === 'VALIDATION') setFieldCodes(firstCodePerField(result.error));
        setFeedback(feedbackFor(result.error));
      }
    } catch {
      setFeedback({ kind: 'offline' });
    }
    submitLock.current = false;
    setSubmitting(false);
  }

  return (
    <main className="flex-1 py-8">
      <Container>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
          <Heading level={1}>{t('title')}</Heading>
          <Text tone="muted">{t('intro')}</Text>

          <form onSubmit={handleSubmit} method="post" noValidate className="flex flex-col gap-6">
            {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}
            {valid ? (
              <Alert tone="success">
                <p>{t('valid')}</p>
                {valid.manualLocalityFlagged ? <p>{t('manualFlagged')}</p> : null}
              </Alert>
            ) : null}

            <GeoSelect
              locale={locale}
              countries={countries}
              onChange={setSelection}
              errors={fieldCodes}
            />
            <GeoPointInput
              value={point}
              onChange={setPoint}
              errors={{ latitude: fieldCodes.latitude, longitude: fieldCodes.longitude }}
              warnings={warnings}
            />

            <Button
              type="submit"
              disabled={!hydrated}
              loading={submitting}
              loadingLabel={t('submitting')}
              className="self-start"
            >
              {t('submit')}
            </Button>
          </form>
        </div>
      </Container>
    </main>
  );
}
