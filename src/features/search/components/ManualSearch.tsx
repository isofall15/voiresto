'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { FieldError } from '@/components/ui/FieldError';
import { Heading } from '@/components/ui/Heading';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { GeoSelect, type GeoSelectValue } from '@/features/geography/components/GeoSelect';
import { fetchGeoCountries } from '@/features/geography/services/geo-client';
import type { GeoCountry } from '@/features/geography/types/geography';
import type { Locale } from '@/i18n/config';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { SEARCH_NAME_MAX_LENGTH, SEARCH_NAME_MIN_LENGTH } from '../types/search';

/** Critères de la recherche manuelle : un nom, un pays, la zone la plus fine choisie, un quartier (chaînes vides si absents). */
export type ManualCriteria = { q: string; country: string; area: string; neighborhood: string };

type ManualSearchProps = {
  locale: Locale;
  /** Vrai si la position du visiteur est connue : un nom peut alors être cherché autour d'elle, sans pays. */
  hasPosition: boolean;
  /** Nom saisi sur l'accueil (adresse `?q=`), recopié dans le champ du nom ; vide s'il n'y en a pas. */
  initialName?: string;
  onSearch: (criteria: ManualCriteria) => void;
};

/**
 * Recherche MANUELLE (repli quand la position est refusée ou indisponible, et choix du visiteur qui cherche ailleurs) : pays, région,
 * ville ou village (listes en cascade du prompt 13), quartier et nom. Au moins le pays ou un nom d'au moins trois lettres.
 * La liste des pays est chargée par le navigateur (route publique mise en cache) : la page de recherche reste STATIQUE, sans lecture de
 * la base à la construction. Le serveur revalide tout : ce formulaire n'est qu'un confort de saisie.
 */
export function ManualSearch({ locale, hasPosition, initialName = '', onSearch }: ManualSearchProps) {
  const t = useTranslations('search.manual');
  const hydrated = useIsHydrated();
  const tGeo = useTranslations('geography.select');
  const [countries, setCountries] = useState<GeoCountry[] | null>(null);
  const [countriesFailed, setCountriesFailed] = useState(false);
  // Compteur de reprises : recharger la liste des pays après un échec.
  const [attempt, setAttempt] = useState(0);
  const [geo, setGeo] = useState<GeoSelectValue>({ countryId: '', unitIds: [], manualLocality: '' });
  // Le nom de l'adresse n'est connu qu'après l'hydratation (page statique) : tant que le visiteur n'a rien tapé (`null`), le champ
  // montre ce nom ; dès qu'il tape, sa saisie l'emporte.
  const [typedName, setName] = useState<string | null>(null);
  const name = typedName ?? initialName;
  const [neighborhood, setNeighborhood] = useState('');
  const [problem, setProblem] = useState<'needCriterion' | 'needScope' | 'nameShort' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchGeoCountries(locale, controller.signal).then(
      (list) => {
        setCountries(list);
        setCountriesFailed(false);
      },
      () => {
        if (!controller.signal.aborted) setCountriesFailed(true);
      },
    );
    return () => controller.abort();
  }, [locale, attempt]);

  // La zone la plus fine choisie ; le quartier n'a de sens qu'à l'intérieur d'une zone.
  const area = geo.unitIds.at(-1) ?? '';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = name.replace(/\s+/g, ' ').trim();
    if (q !== '' && q.length < SEARCH_NAME_MIN_LENGTH) {
      setProblem('nameShort');
      return;
    }
    if (q === '' && geo.countryId === '') {
      setProblem('needCriterion');
      return;
    }
    // Un nom seul n'est pas une recherche : il lui faut un pays ou la position du visiteur (la base refuse aussi un nom seul).
    if (q !== '' && geo.countryId === '' && !hasPosition) {
      setProblem('needScope');
      return;
    }
    setProblem(null);
    onSearch({
      q,
      country: geo.countryId,
      area,
      neighborhood: area === '' ? '' : neighborhood.replace(/\s+/g, ' ').trim(),
    });
  }

  return (
    <form className="flex flex-col gap-5" onSubmit={handleSubmit} noValidate>
      <div className="flex flex-col gap-1">
        <Heading level={2}>{t('title')}</Heading>
        <Text tone="muted">{t('hint')}</Text>
      </div>

      {countries ? (
        <GeoSelect
          locale={locale}
          countries={countries}
          idPrefix="search-geo"
          allowManualLocality={false}
          onChange={(value) => setGeo(value)}
        />
      ) : countriesFailed ? (
        <Alert tone="warning">
          <p>{tGeo('loadError')}</p>
          <Button
            variant="outline"
            className="mt-2 self-start"
            onClick={() => {
              setCountriesFailed(false);
              setAttempt((value) => value + 1);
            }}
          >
            {tGeo('retry')}
          </Button>
        </Alert>
      ) : (
        <div className="flex items-center gap-3 text-base text-ink-muted">
          <Spinner label={tGeo('loading')} />
          <span aria-hidden="true">{tGeo('loading')}</span>
        </div>
      )}

      <Input
        id="search-name"
        label={t('name')}
        hint={t('nameHint')}
        icon="restaurant"
        value={name}
        maxLength={SEARCH_NAME_MAX_LENGTH}
        autoComplete="off"
        enterKeyHint="search"
        error={problem === 'nameShort' ? t('nameShort') : undefined}
        onChange={(event) => setName(event.target.value)}
      />

      <Input
        id="search-neighborhood"
        label={t('neighborhood')}
        hint={area === '' ? t('neighborhoodNeedsArea') : undefined}
        icon="location"
        value={area === '' ? '' : neighborhood}
        maxLength={120}
        autoComplete="off"
        disabled={area === ''}
        onChange={(event) => setNeighborhood(event.target.value)}
      />

      {problem === 'needCriterion' ? <FieldError>{t('needCriterion')}</FieldError> : null}
      {problem === 'needScope' ? <FieldError>{t('needScope')}</FieldError> : null}

      <Button type="submit" icon="search" fullWidth disabled={!hydrated}>
        {t('submit')}
      </Button>
    </form>
  );
}
