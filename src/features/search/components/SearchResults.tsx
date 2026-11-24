'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { OfflineState } from '@/components/ui/OfflineState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { useOnlineStatus } from '@/lib/utils/use-online-status';
import type { SearchState } from '../services/use-search';
import { SEARCH_MAX_DEPTH, SEARCH_PAGE_SIZE } from '../types/search';
import { RestaurantCard } from './RestaurantCard';

type SearchResultsProps = {
  state: Pick<SearchState, 'status' | 'results' | 'hasMore' | 'more' | 'error' | 'approximate'>;
  onLoadMore: () => void;
  onRetry: () => void;
};

/**
 * Résultats de la recherche : chargement (cartes fantômes), erreur claire avec « Réessayer », liste vide expliquée, liste de cartes et
 * bouton « Voir plus » qui charge les dix suivants. La liste est annoncée aux lecteurs d'écran (région « polie »).
 *
 * État HORS CONNEXION (prompt 17, préparé pour l'application installable du prompt 25) : quand la requête échoue faute de réseau ET
 * que le navigateur se sait hors connexion, un message dédié (pictogramme, phrase courte, « Réessayer ») remplace l'erreur
 * générique ; au retour de la connexion, la recherche est relancée toute seule.
 */
export function SearchResults({ state, onLoadMore, onRetry }: SearchResultsProps) {
  const t = useTranslations('search');
  const online = useOnlineStatus();
  const offlineFailure = state.status === 'error' && state.error === 'NETWORK' && !online;

  // Retour du réseau après un échec dû à l'absence de connexion : nouvelle tentative automatique. Seul le PASSAGE hors connexion →
  // connexion la déclenche (jamais au premier rendu, ni à chaque changement de `state`).
  const wasOnline = useRef(online);
  useEffect(() => {
    if (!wasOnline.current && online && state.status === 'error' && state.error === 'NETWORK') onRetry();
    wasOnline.current = online;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  if (state.status === 'idle') return null;

  if (offlineFailure) {
    return (
      <OfflineState
        title={t('offline.title')}
        hint={t('offline.hint')}
        retryLabel={t('offline.retry')}
        onRetry={onRetry}
      />
    );
  }

  if (state.status === 'loading') {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Spinner label={t('results.loading')} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Card key={index}>
              <Skeleton className="aspect-4/3 w-full" />
              <CardBody>
                <Skeleton className="h-6 w-3/4" />
                <Skeleton className="h-12 w-full" />
              </CardBody>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    const message =
      state.error === 'RATE_LIMITED'
        ? t('results.tooMany')
        : state.error === 'NOT_FOUND'
          ? t('approximate.unavailable')
          : t('results.error');
    return (
      <Alert tone="error">
        <p>{message}</p>
        {state.error === 'NOT_FOUND' ? null : (
          <Button variant="outline" className="mt-3" onClick={onRetry}>
            {t('results.retry')}
          </Button>
        )}
      </Alert>
    );
  }

  if (state.results.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center" role="status">
        <Icon name="cutlery" size="xl" className="size-16 text-green-700" />
        <Heading level={3}>{t('results.empty')}</Heading>
        <Text tone="muted">{t('results.emptyHint')}</Text>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {state.approximate ? (
        <Alert tone="info">
          {state.approximate.city
            ? t('approximate.noticeCity', { city: state.approximate.city })
            : t('approximate.notice')}
        </Alert>
      ) : null}

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('results.title')}>
        {state.results.map((restaurant) => (
          <li key={restaurant.id} className="flex">
            <div className="flex w-full flex-col">
              <RestaurantCard restaurant={restaurant} />
            </div>
          </li>
        ))}
      </ul>

      {state.more === 'error' ? <Alert tone="warning">{t('results.moreError')}</Alert> : null}

      {state.hasMore ? (
        <Button
          variant="outline"
          icon="chevronDown"
          fullWidth
          loading={state.more === 'loading'}
          loadingLabel={t('results.moreLoading')}
          onClick={onLoadMore}
        >
          {t('results.more')}
        </Button>
      ) : state.results.length >= SEARCH_MAX_DEPTH ? (
        <Text tone="muted" className="text-center">
          {t('results.limit')}
        </Text>
      ) : state.results.length >= SEARCH_PAGE_SIZE ? (
        <Text tone="muted" className="text-center">
          {t('results.end')}
        </Text>
      ) : null}
    </div>
  );
}
