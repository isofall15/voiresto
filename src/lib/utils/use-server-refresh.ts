'use client';

import { useCallback, useTransition } from 'react';
import { useRouter } from '@/i18n/navigation';

/**
 * Relit la page du serveur après une action et dit, par `refreshing`, que le NOUVEL écran n'est pas encore affiché. Les
 * commandes doivent rester inactives pendant ce temps : sinon un second appui, sur un écran périmé, renvoie la même valeur et
 * le bouton semble ne rien faire (défaut trouvé au prompt 27, plus visible sur un réseau faible).
 */
export function useServerRefresh(): { refreshing: boolean; refresh: () => void } {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);
  return { refreshing, refresh };
}
