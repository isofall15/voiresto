'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ServiceWorkerMessage } from '../services/sw-messages';

/**
 * Enregistre le service worker (en production seulement) et signale une nouvelle version en attente. Rien n'est rechargé
 * tout seul : `apply` n'est appelé que sur demande, la page se recharge une fois la nouvelle version aux commandes.
 */
export function useServiceWorker(enabled: boolean = process.env.NODE_ENV === 'production') {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    if (!enabled || !('serviceWorker' in navigator)) return;
    let cancelled = false;

    const watch = (registration: ServiceWorkerRegistration) => {
      if (cancelled) return;
      // Sans page déjà contrôlée, c'est la première installation : ce n'est pas une mise à jour.
      const offer = (worker: ServiceWorker | null) => {
        if (worker && navigator.serviceWorker.controller) setWaiting(worker);
      };
      offer(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        installing?.addEventListener('statechange', () => {
          if (installing.state === 'installed') offer(installing);
        });
      });
    };

    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => (registration ? watch(registration) : undefined))
      // Refusé par le navigateur (réglage, navigation privée) : le site fonctionne sans.
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  const apply = useCallback(() => {
    if (!waiting) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
    waiting.postMessage({ type: 'SKIP_WAITING' } satisfies ServiceWorkerMessage);
  }, [waiting]);

  return { updateAvailable: waiting !== null, apply };
}
