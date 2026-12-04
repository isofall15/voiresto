'use client';

import { useCallback, useEffect, useState } from 'react';

/** Événement des navigateurs qui savent proposer l'installation (Chrome, Edge) : absent des définitions de TypeScript. */
type InstallPromptEvent = Event & { prompt: () => Promise<unknown> };

export const INSTALL_DISMISSED_KEY = 'voiresto:install-dismissed';
/** Après un refus, l'invitation ne revient pas avant trente jours. */
const QUIET_MS = 30 * 24 * 60 * 60 * 1000;

function recentlyDismissed(now: number): boolean {
  try {
    const at = Number(window.localStorage.getItem(INSTALL_DISMISSED_KEY));
    return at > 0 && now - at < QUIET_MS;
  } catch {
    return false;
  }
}

export function useInstallPrompt() {
  const [event, setEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const keep = (raised: Event) => {
      // L'invitation du navigateur est remplacée par la nôtre, plus discrète.
      raised.preventDefault();
      if (!recentlyDismissed(Date.now())) setEvent(raised as InstallPromptEvent);
    };
    const installed = () => setEvent(null);
    window.addEventListener('beforeinstallprompt', keep);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', keep);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  const install = useCallback(() => {
    if (!event) return;
    // L'événement ne sert qu'une fois.
    setEvent(null);
    void event.prompt();
  }, [event]);

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
    } catch {
      // Sans stockage, l'invitation reviendra à la prochaine visite.
    }
    setEvent(null);
  }, []);

  return { available: event !== null, install, dismiss };
}
