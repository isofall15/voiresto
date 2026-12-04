'use client';

import { useTranslations } from 'next-intl';
import { Icon } from '@/components/ui/Icon';
import { useOnlineStatus } from '@/lib/utils/use-online-status';

/** Bandeau discret d'absence de connexion, sur toutes les pages. */
export function OfflineBanner() {
  const t = useTranslations('pwa.banner');
  const online = useOnlineStatus();

  return (
    <div aria-live="polite">
      {online ? null : (
        <p
          data-testid="offline-banner"
          className="flex items-center justify-center gap-2 border-b border-warning-border bg-warning-bg px-4 py-2 text-base font-bold text-warning-text"
        >
          <Icon name="wifiOff" />
          {t('offline')}
        </p>
      )}
    </div>
  );
}
