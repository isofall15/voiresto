'use client';

import { useTranslations } from 'next-intl';
import { ReasonedAction } from '../../components/ReasonedAction';
import {
  activateRestaurantAction,
  deactivateRestaurantAction,
  suspendRestaurantAction,
} from '../actions/set-restaurant-status';
import type { RestaurantStatus } from '../types/restaurant';

type RestaurantStatusControlsProps = {
  restaurantId: string;
  status: RestaurantStatus;
  /** Permissions détenues : une commande sans permission n'apparaît pas (le serveur la refuse aussi). */
  canActivate: boolean;
  canSuspend: boolean;
  canDeactivate: boolean;
};

/**
 * Commandes de statut d'un restaurant : seules celles permises par son état et par les droits sont proposées. Une commande
 * devenue sans objet reste montée pour que son message de réussite demeure après la relecture de la page.
 */
export function RestaurantStatusControls({
  restaurantId,
  status,
  canActivate,
  canSuspend,
  canDeactivate,
}: RestaurantStatusControlsProps) {
  const t = useTranslations('admin.restaurant');
  const open = status !== 'draft' && status !== 'archived';

  return (
    <div className="flex flex-col gap-3">
      {canActivate ? (
        <ReasonedAction
          hidden={!(open && (status === 'suspended' || status === 'inactive'))}
          label={t('activate')}
          icon="check"
          variant="primary"
          title={t('activateTitle')}
          text={t('activateText')}
          doneMessage={t('activateDone')}
          run={({ reason }) => activateRestaurantAction({ restaurantId, reason })}
        />
      ) : null}
      {canSuspend ? (
        <ReasonedAction
          hidden={!(open && status !== 'suspended')}
          label={t('suspend')}
          icon="lock"
          title={t('suspendTitle')}
          text={t('suspendText')}
          doneMessage={t('suspendDone')}
          double
          run={({ reason }) => suspendRestaurantAction({ restaurantId, reason })}
        />
      ) : null}
      {canDeactivate ? (
        <ReasonedAction
          hidden={!(open && status !== 'inactive')}
          label={t('deactivate')}
          icon="eyeOff"
          title={t('deactivateTitle')}
          text={t('deactivateText')}
          doneMessage={t('deactivateDone')}
          double
          run={({ reason }) => deactivateRestaurantAction({ restaurantId, reason })}
        />
      ) : null}
    </div>
  );
}
