'use client';

import { useEffect, useState } from 'react';
import './globals.css';

type GlobalErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

type GlobalMessages = { title: string; description: string; retry: string; reference: string };

// Un chargeur par langue : seul le fichier utile est téléchargé, et seulement quand cette page s'affiche. Ces
// petits fichiers (src/messages/global-error) existent parce que le gabarit racine a échoué : aucun fournisseur de
// traduction n'est disponible ici.
const loaders: Record<string, () => Promise<{ default: GlobalMessages }>> = {
  fr: () => import('@/messages/global-error/fr.json'),
  en: () => import('@/messages/global-error/en.json'),
  es: () => import('@/messages/global-error/es.json'),
  pt: () => import('@/messages/global-error/pt.json'),
  ar: () => import('@/messages/global-error/ar.json'),
};

/**
 * Dernier filet de sécurité : l'erreur a touché le gabarit racine lui-même. Elle ne montre jamais de détail
 * technique, seulement un message traduit, l'identifiant de corrélation (`digest`) et un bouton pour réessayer.
 */
export default function GlobalError({ error, reset }: GlobalErrorProps) {
  // Langue et textes arrivent ensemble : aucun état n'est écrit de façon synchrone dans l'effet.
  const [loaded, setLoaded] = useState<{ locale: string; messages: GlobalMessages } | null>(null);

  useEffect(() => {
    // Langue du navigateur, limitée à la liste blanche ; sinon français.
    const code = navigator.language.slice(0, 2).toLowerCase();
    const locale = code in loaders ? code : 'fr';
    void loaders[locale]!().then((module) => setLoaded({ locale, messages: module.default }));
  }, []);

  const locale = loaded?.locale ?? 'fr';
  const messages = loaded?.messages;

  return (
    <html lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <body className="flex min-h-screen flex-col">
        <main className="flex flex-1 flex-col items-start gap-4 p-6" role="alert">
          {messages ? (
            <>
              <h1 className="text-2xl font-bold text-ink">{messages.title}</h1>
              <p className="text-base leading-relaxed text-ink">{messages.description}</p>
              {error.digest ? (
                <p className="text-sm text-ink-muted">
                  {messages.reference.replace('{errorId}', error.digest)}
                </p>
              ) : null}
              <button
                type="button"
                onClick={reset}
                className="inline-flex min-h-12 items-center justify-center rounded-lg bg-green-700 px-5 py-3 text-base font-bold text-white hover:bg-green-800"
              >
                {messages.retry}
              </button>
            </>
          ) : null}
        </main>
      </body>
    </html>
  );
}
