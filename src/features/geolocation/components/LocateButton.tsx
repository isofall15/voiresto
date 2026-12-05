'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import type { GeolocationPhase } from '../services/use-geolocation';

type LocateButtonProps = {
  phase: GeolocationPhase;
  onLocate: () => void;
};

/**
 * Bouton « Autour de moi » : grand, avec le pictogramme de position. C'est le SEUL déclencheur de la demande d'autorisation du
 * navigateur (jamais au chargement de la page) ; la phrase d'aide dit à quoi sert la position (seulement à trouver les restaurants proches).
 */
export function LocateButton({ phase, onLocate }: LocateButtonProps) {
  const t = useTranslations('geolocation');
  // Inactif tant que la page n'est pas prête : sur un réseau lent, un appui ne ferait rien.
  const hydrated = useIsHydrated();
  const label =
    phase === 'ready' ? t('refresh') : phase === 'idle' || phase === 'locating' ? t('button') : t('retry');

  return (
    <div className="flex flex-col gap-2">
      <Button
        icon="locate"
        fullWidth
        disabled={!hydrated}
        loading={phase === 'locating'}
        loadingLabel={t('locating')}
        onClick={onLocate}
      >
        {label}
      </Button>
      <Text tone="muted">{t('hint')}</Text>
    </div>
  );
}
