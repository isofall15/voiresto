'use client';

import { useTranslations } from 'next-intl';
import { buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { LocateButton } from '@/features/geolocation/components/LocateButton';
import { LocationStatus } from '@/features/geolocation/components/LocationStatus';
import { useGeolocation } from '@/features/geolocation/services/use-geolocation';
import { SearchResults } from '@/features/search/components/SearchResults';
import { buildSearchQuery } from '@/features/search/services/search-query';
import { useSearch } from '@/features/search/services/use-search';
import { Link } from '@/i18n/navigation';

/** Restaurants montrés sur l'accueil : six au plus (les dix de la page de recherche sont à un lien de là). */
export const HOME_NEARBY_LIMIT = 6;

/**
 * Restaurants près du visiteur, sur l'accueil : le gros bouton « Autour de moi » (vert 700, pictogramme de position) est le SEUL
 * déclencheur de la demande de position (jamais au chargement de la page). Une position déjà mémorisée sur l'appareil lance la
 * recherche tout de suite. Les résultats viennent de l'API publique `/api/search` (la page d'accueil reste STATIQUE) et utilisent la
 * carte de restaurant de la recherche, ses squelettes, son état vide et son état d'erreur ou hors connexion.
 */
export function NearbyRestaurants() {
  const t = useTranslations('publicPages.home');
  const geo = useGeolocation();
  const search = useSearch(geo.position ? buildSearchQuery({ kind: 'nearby', position: geo.position }) : null);

  return (
    <section aria-labelledby="home-nearby" className="flex flex-col gap-4">
      <Heading level={2} id="home-nearby">
        {t('nearbyTitle')}
      </Heading>
      <LocateButton phase={geo.phase} onLocate={geo.locate} />
      <LocationStatus state={geo} onForget={geo.forget} />

      <div aria-live="polite" className="flex flex-col gap-4">
        <SearchResults
          state={{
            status: search.status,
            results: search.results.slice(0, HOME_NEARBY_LIMIT),
            // Pas de « Voir plus » ici : le lien vers la recherche complète le remplace.
            hasMore: false,
            more: 'idle',
            error: search.error,
            approximate: search.approximate,
          }}
          onLoadMore={() => undefined}
          onRetry={search.retry}
        />
        {search.status === 'ready' && search.results.length > 0 ? (
          <Link href="/search" className={buttonClasses({ variant: 'outline', fullWidth: true })}>
            <Icon name="search" />
            {t('nearbySeeAll')}
          </Link>
        ) : null}
      </div>
    </section>
  );
}
