'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/Alert';
import { useOnlineStatus } from '@/lib/utils/use-online-status';

/**
 * Hors connexion, AUCUNE écriture : paiement, renouvellement, compte, restaurants, menus, administration (prompt 25). Tous
 * les champs et boutons de la zone sont désactivés d'un coup (aucun formulaire ne peut être oublié) avec un message clair ;
 * la saisie déjà faite reste. Rien n'est mis en file d'attente : le serveur confirme toujours, au retour du réseau. Les liens
 * restent utilisables.
 */
export function OfflineGuard({ children }: { children: ReactNode }) {
  const t = useTranslations('pwa.guard');
  const online = useOnlineStatus();

  return (
    <>
      {online ? null : (
        <Alert tone="warning" className="mx-4 mt-4">
          {t('message')}
        </Alert>
      )}
      <fieldset disabled={!online} data-testid="offline-guard" className="contents">
        {children}
      </fieldset>
    </>
  );
}
