'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Input } from '@/components/ui/Input';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { pointErrorCode } from '../services/error-codes';
import {
  formatCoordinate,
  geolocationErrorKey,
  isNullIsland,
  parseCoordinate,
} from '../services/client-rules';
import type { GeoPointWarning } from '../types/geography';

/** Coordonnées en TEXTE (ce que l'utilisateur tape) ; `readGeoPoint` les convertit en nombres. */
export type GeoPointValue = { latitude: string; longitude: string };

/** Lit les deux champs : les nombres si les deux sont valables, sinon nul. */
export function readGeoPoint(value: GeoPointValue): { latitude: number; longitude: number } | null {
  const latitude = parseCoordinate(value.latitude, 90);
  const longitude = parseCoordinate(value.longitude, 180);
  if (!latitude.ok || !longitude.ok) return null;
  if (isNullIsland(latitude.value, longitude.value)) return null;
  return { latitude: latitude.value, longitude: longitude.value };
}

/** Partie de l'API de géolocalisation du navigateur dont le composant se sert (remplaçable dans les tests). */
export type GeolocationLike = Pick<Geolocation, 'getCurrentPosition'>;

export type GeoPointInputProps = {
  value: GeoPointValue;
  onChange: (value: GeoPointValue) => void;
  /** Codes d'erreur renvoyés par le serveur : `latitude`, `longitude`. */
  errors?: Readonly<Partial<Record<'latitude' | 'longitude', string>>>;
  /** Avertissements de plausibilité renvoyés par le serveur (jamais un refus). */
  warnings?: readonly GeoPointWarning[];
  idPrefix?: string;
  disabled?: boolean;
  /** API de géolocalisation (par défaut celle du navigateur, lue au moment du clic). */
  geolocation?: GeolocationLike | null;
};

type Status =
  | { kind: 'idle' }
  | { kind: 'locating' }
  | { kind: 'found'; accuracy: number | null }
  | { kind: 'error'; key: 'denied' | 'unavailable' | 'timeout' | 'unsupported' };

/** Délai de la recherche de position : un GPS froid peut être long, mais l'attente doit rester bornée. */
const LOCATE_TIMEOUT_MS = 15_000;

/**
 * Position GPS du RESTAURANT : bouton « Utiliser ma position » (API de géolocalisation HTML5, JAMAIS avant un clic : le
 * navigateur demande alors l'autorisation), saisie ou correction à la main de la latitude et de la longitude, possibilité de
 * réutiliser la position actuelle du téléphone (le bouton devient « Utiliser de nouveau ma position actuelle »), refus et
 * erreurs expliqués clairement. Aucune carte.
 *
 * Cette position n'est PAS celle du visiteur (cahier, partie 4.3) : le titre, le pictogramme « restaurant » et la phrase qui
 * le dit rendent la différence explicite. La référence reste le serveur : bornes, point (0, 0) et plausibilité par rapport
 * au pays y sont revérifiés.
 */
export function GeoPointInput({
  value,
  onChange,
  errors,
  warnings = [],
  idPrefix = 'geo-point',
  disabled = false,
  geolocation,
}: GeoPointInputProps) {
  const t = useTranslations('geography.point');
  // Champs et bouton inactifs tant que la page n'est pas hydratée : une saisie faite avant serait perdue.
  const hydrated = useIsHydrated();
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [touched, setTouched] = useState({ latitude: false, longitude: false });
  const [usedPosition, setUsedPosition] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function locate() {
    const api =
      geolocation !== undefined
        ? geolocation
        : typeof navigator === 'undefined'
          ? null
          : (navigator.geolocation ?? null);
    if (!api) {
      setStatus({ kind: 'error', key: 'unsupported' });
      return;
    }
    setStatus({ kind: 'locating' });
    api.getCurrentPosition(
      (position) => {
        if (!mounted.current) return;
        onChange({
          latitude: formatCoordinate(position.coords.latitude),
          longitude: formatCoordinate(position.coords.longitude),
        });
        setTouched({ latitude: true, longitude: true });
        setUsedPosition(true);
        setStatus({
          kind: 'found',
          accuracy: Number.isFinite(position.coords.accuracy)
            ? Math.round(position.coords.accuracy)
            : null,
        });
      },
      (error) => {
        if (!mounted.current) return;
        setStatus({ kind: 'error', key: geolocationErrorKey(error.code) });
      },
      { enableHighAccuracy: true, timeout: LOCATE_TIMEOUT_MS, maximumAge: 0 },
    );
  }

  function edit(field: 'latitude' | 'longitude', text: string) {
    onChange({ ...value, [field]: text });
    // Une saisie à la main remplace le résultat de la recherche de position.
    if (status.kind === 'found' || status.kind === 'error') setStatus({ kind: 'idle' });
  }

  const latitude = parseCoordinate(value.latitude, 90);
  const longitude = parseCoordinate(value.longitude, 180);

  function clientCode(field: 'latitude' | 'longitude') {
    const parsed = field === 'latitude' ? latitude : longitude;
    if (!parsed.ok) {
      return parsed.problem === 'out_of_range'
        ? (`out_of_range_${field}` as const)
        : parsed.problem;
    }
    // Le point (0, 0) est signalé sur la latitude, comme par le serveur.
    if (
      field === 'latitude' &&
      latitude.ok &&
      longitude.ok &&
      isNullIsland(latitude.value, longitude.value)
    ) {
      return 'null_island' as const;
    }
    return undefined;
  }

  function message(field: 'latitude' | 'longitude'): string | undefined {
    const code =
      (touched[field] ? clientCode(field) : undefined) ?? pointErrorCode(field, errors?.[field]);
    return code ? t(`errors.${code}`) : undefined;
  }

  return (
    <fieldset
      className="flex flex-col gap-4 rounded-lg border-2 border-line p-4"
      disabled={disabled || !hydrated}
    >
      <legend className="flex items-center gap-2 px-2 text-lg font-bold text-ink">
        <Icon name="restaurant" size="lg" />
        {t('title')}
      </legend>

      <p className="flex items-start gap-2 text-base text-ink-muted">
        <Icon name="user" className="mt-0.5" />
        <span>{t('notVisitor')}</span>
      </p>

      <Button
        variant="primary"
        icon="location"
        loading={status.kind === 'locating'}
        loadingLabel={t('locating')}
        onClick={locate}
        className="self-start"
      >
        {usedPosition ? t('useAgain') : t('useMyPosition')}
      </Button>

      <div aria-live="polite" className="flex flex-col gap-2">
        {status.kind === 'found' ? (
          <Alert tone="success">
            <p>{t('found')}</p>
            {status.accuracy !== null ? <p>{t('accuracy', { meters: status.accuracy })}</p> : null}
          </Alert>
        ) : null}
        {status.kind === 'error' ? (
          <Alert tone="warning">{t(`geoErrors.${status.key}`)}</Alert>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          id={`${idPrefix}-latitude`}
          label={t('latitude.label')}
          hint={t('latitude.hint')}
          value={value.latitude}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          dir="ltr"
          aria-required
          error={message('latitude')}
          onChange={(event) => edit('latitude', event.target.value)}
          onBlur={() => setTouched((current) => ({ ...current, latitude: true }))}
        />
        <Input
          id={`${idPrefix}-longitude`}
          label={t('longitude.label')}
          hint={t('longitude.hint')}
          value={value.longitude}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          dir="ltr"
          aria-required
          error={message('longitude')}
          onChange={(event) => edit('longitude', event.target.value)}
          onBlur={() => setTouched((current) => ({ ...current, longitude: true }))}
        />
      </div>

      {warnings.map((warning) => (
        <Alert key={warning} tone="warning">
          {t(`warnings.${warning}`)}
        </Alert>
      ))}
    </fieldset>
  );
}
