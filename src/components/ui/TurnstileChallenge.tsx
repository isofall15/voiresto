'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert } from './Alert';
import { Text } from './Text';

/**
 * Défi Cloudflare Turnstile, chargé de façon DIFFÉRÉE : le script de Cloudflare n'est ajouté à la page qu'au moment où ce
 * composant s'affiche, c'est-à-dire quand le serveur exige le défi (demandes répétées). Les autres visites ne téléchargent rien.
 *
 * Rendu « explicite » (https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/) : le script est chargé
 * avec `render=explicit`, puis le widget est créé dans notre conteneur. Le jeton obtenu est transmis à `onToken` ; il est à usage
 * unique et vaut cinq minutes (le widget en redemande un tout seul à l'expiration, `refresh-expired: 'auto'`).
 *
 * Aucun texte ici : les libellés viennent du parent (fichiers de traduction). Un échec de chargement (réseau coupé, script
 * bloqué) affiche `errorLabel` : le défi ne se contourne jamais, le serveur le réexige.
 */

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type TurnstileOptions = {
  sitekey: string;
  callback: (token: string) => void;
  'error-callback'?: () => void;
  'expired-callback'?: () => void;
  theme?: 'light' | 'dark' | 'auto';
  size?: 'normal' | 'flexible' | 'compact';
  language?: string;
  retry?: 'auto' | 'never';
  'refresh-expired'?: 'auto' | 'manual' | 'never';
};

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileOptions) => string | undefined;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

/** Charge le script une seule fois par page ; un échec est oublié pour permettre un nouvel essai. */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile_missing'));
    script.onerror = () => reject(new Error('turnstile_load_failed'));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    loading = null;
    document.querySelector(`script[src="${SCRIPT_URL}"]`)?.remove();
    throw error;
  });
  return loading;
}

export type TurnstileChallengeProps = {
  /** Clé PUBLIQUE du widget, transmise par le serveur au moment du défi. */
  siteKey: string;
  /** Langue de l'interface du widget (code de langue de la page : fr, en, es, pt, ar). */
  language: string;
  /** Appelé avec le jeton quand le défi est réussi. */
  onToken: (token: string) => void;
  /** Appelé quand le jeton expire : le parent doit oublier celui qu'il détient. */
  onExpire?: () => void;
  /** Texte pendant le chargement du script. */
  loadingLabel: string;
  /** Texte si le script n'a pas pu se charger ou si le widget a signalé une erreur. */
  errorLabel: string;
};

export function TurnstileChallenge({
  siteKey,
  language,
  onToken,
  onExpire,
  loadingLabel,
  errorLabel,
}: TurnstileChallengeProps) {
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  // Les rappels sont lus au moment de l'appel : le widget n'est pas recréé quand le parent se redessine.
  const callbacks = useRef({ onToken, onExpire });
  useEffect(() => {
    callbacks.current = { onToken, onExpire };
  });

  useEffect(() => {
    let cancelled = false;
    let widgetId: string | undefined;
    let api: TurnstileApi | undefined;

    loadTurnstile()
      .then((loaded) => {
        if (cancelled || !container.current) return;
        api = loaded;
        widgetId = loaded.render(container.current, {
          sitekey: siteKey,
          theme: 'light',
          size: 'flexible',
          language,
          retry: 'auto',
          'refresh-expired': 'auto',
          callback: (token) => callbacks.current.onToken(token),
          'error-callback': () => setState('error'),
          'expired-callback': () => callbacks.current.onExpire?.(),
        });
        setState('ready');
      })
      .catch(() => {
        if (!cancelled) setState('error');
      });

    return () => {
      cancelled = true;
      if (api && widgetId !== undefined) api.remove(widgetId);
    };
  }, [siteKey, language]);

  return (
    <div className="flex flex-col gap-3">
      {state === 'loading' ? (
        <Text tone="muted" role="status">
          {loadingLabel}
        </Text>
      ) : null}
      {state === 'error' ? <Alert tone="error">{errorLabel}</Alert> : null}
      <div ref={container} />
    </div>
  );
}
