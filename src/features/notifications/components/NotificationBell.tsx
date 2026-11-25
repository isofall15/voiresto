'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { unreadCountAction } from '../actions/notifications';
import { UNREAD_POLL_INTERVAL_MS } from '../types/notification';

/** Après autant d'échecs de suite, on cesse d'interroger (réseau coupé, session expirée) : pas de harcèlement du serveur. */
export const MAX_POLL_FAILURES = 5;

/** Au-delà de ce nombre, le compteur affiche « 99+ » (il reste lisible dans un petit cercle). */
const COUNT_DISPLAY_CAP = 99;

/**
 * Cloche du centre de notifications : un grand lien (48 px) vers la liste, avec le NOMBRE de notifications non lues dans une pastille
 * (le nombre et la cloche portent le sens ; la couleur n'est jamais seule). Le compteur initial vient du serveur ; ensuite le
 * navigateur l'actualise toutes les minutes ET à chaque retour sur l'onglet, par une petite action serveur (repli simple de
 * l'interrogation : aucune connexion permanente, adaptée aux réseaux faibles). Il se met en pause quand l'onglet est masqué ou
 * quand le navigateur est hors ligne.
 */
export function NotificationBell({ initialCount }: { initialCount: number }) {
  const t = useTranslations('notifications');
  const [count, setCount] = useState(initialCount);
  const [serverCount, setServerCount] = useState(initialCount);
  const failures = useRef(0);

  // Le serveur peut renvoyer un compteur plus récent (navigation, actualisation de la page) : on le prend. Ajustement pendant le
  // rendu, comme le recommande React (pas d'effet qui déclenche un second rendu).
  if (serverCount !== initialCount) {
    setServerCount(initialCount);
    setCount(initialCount);
  }

  useEffect(() => {
    let stopped = false;

    async function refresh() {
      if (stopped || failures.current >= MAX_POLL_FAILURES) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        const result = await unreadCountAction({});
        if (stopped) return;
        if (result.ok) {
          failures.current = 0;
          setCount(result.data.count);
        } else {
          failures.current += 1;
        }
      } catch {
        failures.current += 1;
      }
    }

    const timer = setInterval(() => void refresh(), UNREAD_POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const label = count > 0 ? t('bell.labelUnread', { count }) : t('bell.label');

  return (
    <Link
      href="/dashboard/notifications"
      prefetch={false}
      aria-label={label}
      className="relative inline-flex size-12 items-center justify-center rounded-lg text-green-700 hover:bg-green-50"
    >
      <Icon name="bell" size="xl" />
      {count > 0 ? (
        <span
          aria-hidden="true"
          data-testid="notification-count"
          className="absolute -end-1 -top-1 inline-flex min-w-6 items-center justify-center rounded-full bg-green-700 px-1.5 text-sm font-bold leading-6 text-white"
        >
          {count > COUNT_DISPLAY_CAP ? `${COUNT_DISPLAY_CAP}+` : count}
        </span>
      ) : null}
    </Link>
  );
}
