'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useInstallPrompt } from '../hooks/use-install-prompt';
import { useServiceWorker } from '../hooks/use-service-worker';

const box =
  'sticky bottom-0 z-10 flex flex-wrap items-center justify-center gap-3 border-t-2 border-gold-500 bg-white px-4 py-3';

/**
 * Invitations discrètes en bas de l'écran : nouvelle version disponible (bouton « Mettre à jour ») et, sinon, installation
 * de l'application. Ce composant enregistre aussi le service worker.
 */
export function AppNotices() {
  const update = useTranslations('pwa.update');
  const install = useTranslations('pwa.install');
  const worker = useServiceWorker();
  const prompt = useInstallPrompt();

  if (worker.updateAvailable) {
    return (
      <div role="status" className={box}>
        <p className="text-base font-bold text-ink">{update('available')}</p>
        <Button icon="refresh" onClick={worker.apply}>
          {update('apply')}
        </Button>
      </div>
    );
  }

  if (!prompt.available) return null;

  return (
    <div role="region" aria-label={install('title')} className={box}>
      <p className="text-base font-bold text-ink">{install('title')}</p>
      <Button icon="download" onClick={prompt.install}>
        {install('action')}
      </Button>
      <button
        type="button"
        onClick={prompt.dismiss}
        aria-label={install('dismiss')}
        className="inline-flex size-12 items-center justify-center rounded-lg text-ink hover:bg-surface"
      >
        <Icon name="close" size="lg" />
      </button>
    </div>
  );
}
