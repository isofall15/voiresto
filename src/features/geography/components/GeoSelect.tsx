'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Spinner } from '@/components/ui/Spinner';
import type { Locale } from '@/i18n/config';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { manualLocalityProblem, normalizeLocalityText } from '../services/client-rules';
import { selectErrorCode } from '../services/error-codes';
import { httpGeoFetcher, type GeoFetcher } from '../services/geo-client';
import type { GeoCountry, GeoLevel, GeoOption } from '../types/geography';

/** Valeur du composant : le pays, les unités choisies du niveau le plus haut au plus bas, et la localité saisie (texte brut). */
export type GeoSelectValue = { countryId: string; unitIds: string[]; manualLocality: string };

/** `complete` : tous les niveaux obligatoires du pays sont choisis ; `loading` : une liste est en cours de chargement. */
export type GeoSelectState = { complete: boolean; loading: boolean };

export type GeoSelectProps = {
  locale: Locale;
  /** Pays proposés (lus par le serveur dans la table `countries`, déjà dans la langue de la page). */
  countries: readonly GeoCountry[];
  /** Valeur de départ (reprise d'un brouillon) : lue une seule fois, au montage. */
  initialValue?: Partial<GeoSelectValue>;
  /** Appelé à chaque changement de choix ou de chargement (la fonction peut changer à chaque rendu sans conséquence). */
  onChange?: (value: GeoSelectValue, state: GeoSelectState) => void;
  /** Codes d'erreur renvoyés par le serveur, par champ : `countryId`, `unitIds.<position>`, `level.<code>`, `manualLocality`. */
  errors?: Readonly<Record<string, string>>;
  /** Préfixe des identifiants des champs (plusieurs instances sur une page). */
  idPrefix?: string;
  disabled?: boolean;
  /**
   * Propose la saisie d'une localité absente des données (défaut : oui, pour l'assistant de création d'un restaurant). Faux pour une
   * RECHERCHE : chercher une localité inexistante n'a pas de sens.
   */
  allowManualLocality?: boolean;
  /** Lecteur des listes (par défaut : routes publiques de l'application) ; les tests fournissent le leur. */
  fetcher?: GeoFetcher;
};

type Step = { options: GeoOption[]; selectedId: string };

/**
 * Listes déroulantes EN CASCADE : pays, puis chaque niveau de la hiérarchie du pays (région, département, arrondissement...).
 *
 *  - chaque choix filtre le niveau inférieur (les enfants du choix) et RÉINITIALISE les niveaux suivants (ils disparaissent) ;
 *  - les niveaux que le pays n'a pas, ou sans aucune donnée sous le choix, n'apparaissent jamais (aucun niveau inexistant n'est
 *    imposé) ; le libellé de chaque liste est le nom LOCAL du niveau dans ce pays ;
 *  - chargement léger et tolérant aux connexions lentes : une seule liste à la fois, réponses minimales mises en cache, délai
 *    de lecture borné, message clair et bouton « Réessayer » en cas d'échec, sans perdre les choix déjà faits ;
 *  - saisie contrôlée complémentaire pour une ville ou un village absent des données (texte brut, signalé à la modération).
 *
 * Le serveur revalide toute la chaîne (`checkGeoChain`) : cette interface n'est qu'un confort de saisie.
 */
export function GeoSelect({
  locale,
  countries,
  initialValue,
  onChange,
  errors,
  idPrefix = 'geo',
  disabled = false,
  allowManualLocality = true,
  fetcher = httpGeoFetcher,
}: GeoSelectProps) {
  const t = useTranslations('geography.select');
  // Le choix du pays reste inactif tant que la page n'est pas hydratée : sur un réseau lent, un choix fait avant serait perdu.
  const hydrated = useIsHydrated();

  const [countryId, setCountryId] = useState(initialValue?.countryId ?? '');
  const [levels, setLevels] = useState<GeoLevel[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  /** Rang de la liste en cours de chargement (le rang de la liste suivante quand on attend les enfants d'un choix). */
  const [loadingIndex, setLoadingIndex] = useState<number | null>(null);
  const [failure, setFailure] = useState<{ retry: () => void } | null>(null);
  const [manualOpen, setManualOpen] = useState((initialValue?.manualLocality ?? '') !== '');
  const [manualText, setManualText] = useState(initialValue?.manualLocality ?? '');
  const [manualTouched, setManualTouched] = useState(false);

  // Une seule lecture compte à la fois : une réponse arrivée après un nouveau choix est ignorée.
  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const onChangeRef = useRef(onChange);
  const fetcherRef = useRef(fetcher);
  const localeRef = useRef(locale);
  useEffect(() => {
    onChangeRef.current = onChange;
    fetcherRef.current = fetcher;
    localeRef.current = locale;
  });

  function beginRequest() {
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    const id = ++generation.current;
    return { signal: own.signal, isCurrent: () => generation.current === id };
  }

  async function loadCountry(nextCountryId: string) {
    const request = beginRequest();
    setCountryId(nextCountryId);
    setLevels([]);
    setSteps([]);
    setFailure(null);
    setManualOpen(false);
    setManualText('');
    setManualTouched(false);
    if (nextCountryId === '') {
      setLoadingIndex(null);
      return;
    }
    setLoadingIndex(0);
    try {
      const [loadedLevels, roots] = await Promise.all([
        fetcherRef.current.levels(nextCountryId, localeRef.current, request.signal),
        fetcherRef.current.children(nextCountryId, null, localeRef.current, request.signal),
      ]);
      if (!request.isCurrent()) return;
      setLevels(loadedLevels);
      setSteps(roots.length > 0 ? [{ options: roots, selectedId: '' }] : []);
      setLoadingIndex(null);
    } catch {
      if (!request.isCurrent()) return;
      setLoadingIndex(null);
      setFailure({ retry: () => void loadCountry(nextCountryId) });
    }
  }

  async function selectUnit(index: number, unitId: string) {
    const request = beginRequest();
    setFailure(null);
    setSteps((current) =>
      current
        .slice(0, index + 1)
        .map((step, position) => (position === index ? { ...step, selectedId: unitId } : step)),
    );
    if (unitId === '') {
      setLoadingIndex(null);
      return;
    }
    setLoadingIndex(index + 1);
    try {
      const children = await fetcherRef.current.children(
        countryId,
        unitId,
        localeRef.current,
        request.signal,
      );
      if (!request.isCurrent()) return;
      setSteps((current) =>
        children.length > 0
          ? [...current.slice(0, index + 1), { options: children, selectedId: '' }]
          : current.slice(0, index + 1),
      );
      setLoadingIndex(null);
    } catch {
      if (!request.isCurrent()) return;
      setLoadingIndex(null);
      setFailure({ retry: () => void selectUnit(index, unitId) });
    }
  }

  // Reprise d'un brouillon : le pays, puis chaque unité dans l'ordre, rechargés une seule fois au montage.
  useEffect(() => {
    const start = initialValue;
    if (!start?.countryId) return;
    const request = beginRequest();
    void (async () => {
      setLoadingIndex(0);
      try {
        const [loadedLevels, roots] = await Promise.all([
          fetcherRef.current.levels(start.countryId as string, localeRef.current, request.signal),
          fetcherRef.current.children(
            start.countryId as string,
            null,
            localeRef.current,
            request.signal,
          ),
        ]);
        const restored: Step[] = roots.length > 0 ? [{ options: roots, selectedId: '' }] : [];
        for (const [index, unitId] of (start.unitIds ?? []).entries()) {
          const step = restored[index];
          if (!step || !step.options.some((option) => option.id === unitId)) break;
          step.selectedId = unitId;
          const children = await fetcherRef.current.children(
            start.countryId as string,
            unitId,
            localeRef.current,
            request.signal,
          );
          if (children.length > 0) restored.push({ options: children, selectedId: '' });
        }
        if (!request.isCurrent()) return;
        setLevels(loadedLevels);
        setSteps(restored);
        setLoadingIndex(null);
      } catch {
        if (!request.isCurrent()) return;
        setLoadingIndex(null);
        setFailure({ retry: () => void loadCountry(start.countryId as string) });
      }
    })();
    return () => {
      controller.current?.abort();
    };
    // Montage seulement : la valeur de départ n'est pas relue ensuite.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const levelById = new Map(levels.map((level) => [level.id, level]));
  const unitIds = steps.map((step) => step.selectedId).filter((id) => id !== '');
  const chosenLevelIds = new Set(
    steps.flatMap((step) => {
      const chosen = step.options.find((option) => option.id === step.selectedId);
      return chosen ? [chosen.levelId] : [];
    }),
  );
  // Un pays sans aucun niveau déclaré n'impose aucun choix : le pays seul suffit (la localité reste saisissable à la main).
  const complete =
    countryId !== '' &&
    loadingIndex === null &&
    failure === null &&
    levels.every((level) => !level.isRequired || chosenLevelIds.has(level.id));
  const manualValue = manualOpen ? normalizeLocalityText(manualText) : '';

  // Remontée du choix au parent, sans boucle : seules les données ci-dessous la déclenchent.
  const unitKey = unitIds.join(',');
  useEffect(() => {
    onChangeRef.current?.(
      { countryId, unitIds: unitKey === '' ? [] : unitKey.split(','), manualLocality: manualValue },
      { complete, loading: loadingIndex !== null },
    );
  }, [countryId, unitKey, manualValue, complete, loadingIndex]);

  function errorText(code: string | undefined): string | undefined {
    const known = selectErrorCode(code);
    return known ? t(`errors.${known}`) : undefined;
  }

  function levelLabel(level: GeoLevel | undefined): string {
    if (level?.label) return level.label;
    return t(`levels.${level?.hierarchyLevel ?? 'other'}`);
  }

  const manualCode = selectErrorCode(
    (manualOpen && manualTouched ? manualLocalityProblem(manualText) : null) ??
      errors?.manualLocality,
  );
  // La saisie d'une localité est toujours possible une fois le pays chargé, y compris pour un pays SANS donnée géographique.
  const showManual =
    allowManualLocality && countryId !== '' && loadingIndex === null && failure === null;

  return (
    <div className="flex flex-col gap-5">
      <Select
        id={`${idPrefix}-country`}
        label={t('country.label')}
        value={countryId}
        disabled={disabled || !hydrated}
        aria-required
        error={errorText(errors?.countryId)}
        onChange={(event) => void loadCountry(event.target.value)}
      >
        <option value="">{t('country.placeholder')}</option>
        {countries.map((country) => (
          <option key={country.id} value={country.id}>
            {country.name}
          </option>
        ))}
      </Select>

      {steps.map((step, index) => {
        const level = levelById.get(step.options[0]?.levelId ?? '');
        const code =
          errors?.[`unitIds.${index}`] ?? (level ? errors?.[`level.${level.code}`] : undefined);
        return (
          <Select
            key={`${countryId}-${index}`}
            id={`${idPrefix}-level-${index}`}
            label={levelLabel(level)}
            value={step.selectedId}
            disabled={disabled}
            aria-required={level?.isRequired ?? false}
            error={errorText(code)}
            onChange={(event) => void selectUnit(index, event.target.value)}
          >
            <option value="">{t('placeholder')}</option>
            {step.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </Select>
        );
      })}

      {loadingIndex !== null ? (
        <div className="flex items-center gap-3 text-base text-ink-muted">
          <Spinner label={t('loading')} />
          <span aria-hidden="true">{t('loading')}</span>
        </div>
      ) : null}

      {failure ? (
        <Alert tone="warning">
          <p>{t('loadError')}</p>
          <Button variant="outline" onClick={failure.retry} className="mt-2 self-start">
            {t('retry')}
          </Button>
        </Alert>
      ) : null}

      {showManual ? (
        manualOpen ? (
          <div className="flex flex-col gap-3">
            <Input
              id={`${idPrefix}-manual`}
              label={t('manual.label')}
              hint={t('manual.hint')}
              icon="location"
              value={manualText}
              maxLength={200}
              autoComplete="off"
              disabled={disabled}
              error={manualCode ? t(`errors.${manualCode}`) : undefined}
              onChange={(event) => setManualText(event.target.value)}
              onBlur={() => setManualTouched(true)}
            />
            <Button
              variant="outline"
              className="self-start"
              disabled={disabled}
              onClick={() => {
                setManualOpen(false);
                setManualText('');
                setManualTouched(false);
              }}
            >
              {t('manual.cancel')}
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            icon="plus"
            className="self-start"
            disabled={disabled}
            onClick={() => setManualOpen(true)}
          >
            {t('manual.toggle')}
          </Button>
        )
      ) : null}
    </div>
  );
}
