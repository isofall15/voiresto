'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { LocateButton } from '@/features/geolocation/components/LocateButton';
import { LocationStatus } from '@/features/geolocation/components/LocationStatus';
import { useGeolocation } from '@/features/geolocation/services/use-geolocation';
import type { Locale } from '@/i18n/config';
import { useSearchParam } from '@/lib/utils/use-search-param';
import { buildSearchQuery, type SearchSpec } from '../services/search-query';
import { useSearch } from '../services/use-search';
import { SEARCH_NAME_MAX_LENGTH, SEARCH_NAME_MIN_LENGTH } from '../types/search';
import { ManualSearch, type ManualCriteria } from './ManualSearch';
import { SearchResults } from './SearchResults';

type SearchExperienceProps = { locale: Locale };

/**
 * Page de recherche : « Autour de moi » (géolocalisation après un clic), repli par zone (pays, région, ville, quartier, nom) et, en
 * solution secondaire, localisation APPROXIMATIVE par la connexion (jamais de distance affichée). Les résultats viennent de la base
 * (PostGIS) par `/api/search` : aucune distance n'est calculée dans le navigateur.
 *
 * Priorité : une recherche manuelle validée l'emporte ; sinon la localisation approximative demandée ; sinon la position (mesurée ou
 * mémorisée sur l'appareil). Une position mémorisée lance la recherche sans nouvelle demande d'autorisation.
 */
export function SearchExperience({ locale }: SearchExperienceProps) {
  const t = useTranslations('search');
  const geo = useGeolocation();
  const [manual, setManual] = useState<ManualCriteria | null>(null);
  const [approximate, setApproximate] = useState(false);
  // Nom saisi dans la barre de recherche de l'accueil (`/search?q=...`), lu dans le navigateur : la page reste STATIQUE. Valeur non
  // fiable : nettoyée ici, revalidée par le serveur. Abandonné dès que le visiteur choisit une autre recherche.
  const rawName = useSearchParam('q');
  const urlName = (rawName ?? '').replace(/\s+/g, ' ').trim().slice(0, SEARCH_NAME_MAX_LENGTH);
  const [urlNameDismissed, setUrlNameDismissed] = useState(false);
  const activeUrlName = !urlNameDismissed && urlName.length >= SEARCH_NAME_MIN_LENGTH ? urlName : '';

  // Un nom venu de l'accueil se cherche AUTOUR de la position connue (un nom seul est refusé : il lui faut une zone ou une position) ;
  // sans position, le champ du nom est prérempli et le visiteur choisit un pays.
  const spec: SearchSpec | null = manual
    ? { kind: 'zone', position: geo.position, ...manual }
    : approximate
      ? { kind: 'approximate' }
      : geo.position && activeUrlName !== ''
        ? { kind: 'zone', position: geo.position, q: activeUrlName, country: '', area: '', neighborhood: '' }
        : geo.position
          ? { kind: 'nearby', position: geo.position }
          : null;
  const search = useSearch(spec ? buildSearchQuery(spec) : null);

  // L'offre « connexion » n'apparaît qu'après un échec de la position : solution secondaire, jamais une première proposition.
  const positionFailed =
    geo.phase === 'denied' ||
    geo.phase === 'unavailable' ||
    geo.phase === 'timeout' ||
    geo.phase === 'unsupported';

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="search-near-me" className="flex flex-col gap-4">
        <Heading level={2} id="search-near-me">
          {t('nearMe.title')}
        </Heading>
        <LocateButton
          phase={geo.phase}
          onLocate={() => {
            setManual(null);
            setApproximate(false);
            setUrlNameDismissed(true);
            geo.locate();
          }}
        />
        <LocationStatus
          state={geo}
          onForget={() => {
            geo.forget();
            setApproximate(false);
          }}
        />
        {positionFailed ? (
          <div className="flex flex-col gap-2">
            <Button
              variant="outline"
              icon="info"
              fullWidth
              onClick={() => {
                setManual(null);
                setApproximate(true);
              }}
            >
              {t('approximate.button')}
            </Button>
            <Text tone="muted">{t('approximate.hint')}</Text>
          </div>
        ) : null}
      </section>

      <section aria-label={t('manual.title')}>
        <ManualSearch
          locale={locale}
          hasPosition={geo.position !== null}
          initialName={activeUrlName}
          onSearch={(criteria) => {
            setManual(criteria);
            setApproximate(false);
            setUrlNameDismissed(true);
          }}
        />
      </section>

      <section aria-labelledby="search-results" aria-live="polite" className="flex flex-col gap-4">
        {spec ? (
          <Heading level={2} id="search-results">
            {t('results.title')}
          </Heading>
        ) : null}
        <SearchResults state={search} onLoadMore={search.loadMore} onRetry={search.retry} />
      </section>
    </div>
  );
}
