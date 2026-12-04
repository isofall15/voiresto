'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useOnlineStatus } from '@/lib/utils/use-online-status';
import { readRecent, recordVisit, type Visit } from '../services/recent-store';
import { savedMarkFor } from '../services/saved-mark';
import type { ServiceWorkerMessage } from '../services/sw-messages';
import { formatSavedDate } from '../services/format-date';

/**
 * Demande au service worker de garder la page et ses photos déjà affichées. « ready » attend la fin de son installation : à
 * la toute première visite, la page a été chargée sans lui.
 */
function keepPage(url: string): void {
  void navigator.serviceWorker?.ready.then((registration) => {
    const photos = Array.from(document.querySelectorAll<HTMLImageElement>('main img'))
      .filter((image) => image.complete && image.naturalWidth > 0)
      .map((image) => image.currentSrc || image.src);
    registration.active?.postMessage({ type: 'CACHE_PAGE', url, photos } satisfies ServiceWorkerMessage);
  });
}

/**
 * Sur la fiche et les menus d'un restaurant. Avec le réseau : retient la visite et demande au service worker de garder la
 * page. Copie enregistrée ou réseau coupé : dit « Données enregistrées » et la date de la dernière mise à jour.
 */
export function SavedCopy({ slug, name, place, locale, kind }: Visit) {
  const t = useTranslations('pwa.saved');
  const language = useLocale();
  const online = useOnlineStatus();
  const [state, setState] = useState<{ fromCopy: boolean; updatedAt: string }>({ fromCopy: false, updatedAt: '' });

  useEffect(() => {
    let cancelled = false;
    const mark = savedMarkFor(window.location.pathname);
    const fromCopy = mark !== null;

    async function remember() {
      if (!fromCopy && navigator.onLine) {
        await recordVisit({ slug, name, place, locale, kind });
        keepPage(window.location.pathname);
      }
      const entry = (await readRecent()).find((candidate) => candidate.slug === slug);
      if (!cancelled) setState({ fromCopy, updatedAt: mark || entry?.updatedAt || '' });
    }

    void remember();
    return () => {
      cancelled = true;
    };
  }, [slug, name, place, locale, kind]);

  if (online && !state.fromCopy) return null;

  const date = formatSavedDate(state.updatedAt, language);

  return (
    <p
      role="status"
      data-testid="saved-copy"
      className="flex flex-wrap items-center justify-center gap-2 border-b border-info-border bg-info-bg px-4 py-2 text-base text-info-text"
    >
      <Icon name="clock" />
      <strong>{t('title')}</strong>
      {date ? <span>{t('updated', { date })}</span> : null}
    </p>
  );
}
