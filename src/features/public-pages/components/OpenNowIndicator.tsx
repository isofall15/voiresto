'use client';

import { useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/Badge';
import { openStateNow, type TimedService } from '../services/open-now';
import { formatServiceTime } from '@/i18n/formats';
import { CATEGORY_ICONS } from '@/features/menus/components/category-icons';

type OpenNowIndicatorProps = {
  timezone: string;
  services: readonly TimedService[];
};

/** Une « minute » entière depuis 1970 : le seul état suivi (le calcul se refait quand elle change). */
function subscribe(notify: () => void) {
  const timer = window.setInterval(notify, 30_000);
  return () => window.clearInterval(timer);
}
const minuteNow = () => Math.floor(Date.now() / 60_000);
/** Rendu serveur et tout premier rendu du navigateur : pas d'heure (la page mise en cache ne contient jamais d'état « ouvert »). */
const noTime = () => null;

/**
 * « Ouvert maintenant » : petit îlot CLIENT. L'état dépend de l'heure de la visite, jamais de celle de la génération de la page :
 * calculé ici, à partir des horaires de service et du fuseau du restaurant, il laisse la page entière statique et mise en cache.
 * Avant l'hydratation (et pour un restaurant sans horaires), la place est réservée sans rien afficher d'inexact.
 *
 * Le sens n'est jamais porté par la couleur seule : pictogramme (coche ou horloge) et texte (« Ouvert maintenant » / « Fermé pour le
 * moment »). Mis à jour toutes les trente secondes si la page reste ouverte.
 */
export function OpenNowIndicator({ timezone, services }: OpenNowIndicatorProps) {
  const t = useTranslations('publicPages.openNow');
  const tMenus = useTranslations('menus.categories');
  const locale = useLocale();
  const minute = useSyncExternalStore(subscribe, minuteNow, noTime);

  const state = minute === null ? null : openStateNow(services, timezone, new Date(minute * 60_000));
  // Réserve la hauteur de la pastille : aucun décalage de mise en page à l'hydratation.
  if (state === null) return <div className="min-h-8" aria-hidden="true" />;

  return (
    <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1" role="status">
      {state.status === 'open' ? (
        <>
          <Badge tone="success" icon={CATEGORY_ICONS[state.kind]}>
            {t('open')}
          </Badge>
          <span className="text-base text-ink">
            {t('until', { service: tMenus(state.kind), time: formatServiceTime(state.closesAt, locale) })}
          </span>
        </>
      ) : (
        <>
          <Badge tone="neutral" icon="clock">
            {t('closed')}
          </Badge>
          {state.next ? (
            <span className="text-base text-ink">
              {t('next', { service: tMenus(state.next.kind), time: formatServiceTime(state.next.opensAt, locale) })}
            </span>
          ) : null}
        </>
      )}
    </div>
  );
}
