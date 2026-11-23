'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { formatAge } from '../services/format-age';
import type { GeolocationPhase, GeolocationState } from '../services/use-geolocation';

type LocationStatusProps = {
  state: Pick<GeolocationState, 'phase' | 'savedAt' | 'source'>;
  onForget: () => void;
};

const FAILURES = ['denied', 'unavailable', 'timeout', 'unsupported'] as const;
type Failure = (typeof FAILURES)[number];

function isFailure(phase: GeolocationPhase): phase is Failure {
  return (FAILURES as readonly string[]).includes(phase);
}

/**
 * Explique l'état de la position, en phrases courtes et avec une icône :
 *  - refus, indisponibilité, délai dépassé, navigateur sans géolocalisation : un message clair et la suite possible (chercher par zone) ;
 *  - position mémorisée : sa date et un bouton pour l'oublier (la position ne reste jamais contre la volonté du visiteur).
 */
export function LocationStatus({ state, onForget }: LocationStatusProps) {
  const t = useTranslations('geolocation');
  const locale = useLocale() as Locale;
  // Instant de référence figé au premier rendu : la date affichée est relative à ce moment.
  const [now] = useState(() => Date.now());

  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {isFailure(state.phase) ? (
        <Alert tone="warning">
          <span className="block">{t(state.phase)}</span>
          {state.phase === 'denied' ? <span className="mt-1 block">{t('deniedHelp')}</span> : null}
        </Alert>
      ) : null}

      {state.source === 'saved' && state.savedAt !== null ? (
        <div className="flex flex-col gap-2">
          <Text tone="muted">{t('saved', { when: formatAge(state.savedAt, now, locale) })}</Text>
          <Button variant="outline" icon="trash" onClick={onForget}>
            {t('forget')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
