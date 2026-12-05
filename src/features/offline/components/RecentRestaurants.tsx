'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { formatSavedDate } from '../services/format-date';
import { readRecent, type RecentRestaurant } from '../services/recent-store';

/**
 * Bouton « Réessayer » et derniers restaurants consultés, sur la page hors connexion. Les liens sont de vrais liens (pas de
 * navigation interne) : le service worker sert la page enregistrée.
 */
export function RecentRestaurants({ retryLabel }: { retryLabel: string }) {
  const t = useTranslations('pwa.recent');
  const language = useLocale();
  const hydrated = useIsHydrated();
  const [entries, setEntries] = useState<RecentRestaurant[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void readRecent().then((found) => {
      if (!cancelled) setEntries(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <Button variant="outline" icon="refresh" className="self-center" disabled={!hydrated} onClick={() => window.location.reload()}>
        {retryLabel}
      </Button>

      {entries === null ? null : (
        <section aria-labelledby="recent-restaurants" className="flex flex-col gap-3">
          <Heading level={2} id="recent-restaurants">
            {t('title')}
          </Heading>
          {entries.length === 0 ? (
            <p className="text-base text-ink-muted">{t('empty')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {entries.map((entry) => (
                <li key={entry.slug} className="flex flex-col gap-2 rounded-xl border border-line bg-white p-4">
                  <Heading level={3}>{entry.name}</Heading>
                  {entry.place ? (
                    <p className="flex items-start gap-2 text-base text-ink">
                      <Icon name="location" className="mt-0.5 shrink-0 text-green-700" />
                      <span>{entry.place}</span>
                    </p>
                  ) : null}
                  <p className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                    <Icon name="clock" />
                    <span>{t('saved', { date: formatSavedDate(entry.updatedAt, language) })}</span>
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {entry.pages.restaurant ? (
                      <ButtonLink href={entry.pages.restaurant} icon="restaurant">
                        {t('restaurant')}
                      </ButtonLink>
                    ) : null}
                    {entry.pages.menus ? (
                      <ButtonLink href={entry.pages.menus} variant="outline" icon="menu">
                        {t('menus')}
                      </ButtonLink>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
