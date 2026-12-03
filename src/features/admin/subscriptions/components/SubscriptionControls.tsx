'use client';

import { useTranslations } from 'next-intl';
import { ReasonedAction } from '../../components/ReasonedAction';
import { manageSubscriptionAction } from '../actions/manage-subscription';
import type { Database } from '@/lib/supabase/database.types';

type SubscriptionControlsProps = {
  subscriptionId: string;
  status: Database['public']['Enums']['subscription_status'];
};

/**
 * Actions manuelles sur un abonnement (« subscriptions:manage ») : seules celles permises par son état sont proposées. Une
 * commande devenue sans objet reste montée pour que son message de réussite demeure.
 */
export function SubscriptionControls({ subscriptionId, status }: SubscriptionControlsProps) {
  const t = useTranslations('admin.subscription');

  return (
    <div className="flex flex-col gap-3">
      <ReasonedAction
        hidden={!(status === 'active' || status === 'expired' || status === 'suspended')}
        label={t('extend')}
        icon="plus"
        variant="primary"
        title={t('extendTitle')}
        text={t('extendText')}
        doneMessage={t('extendDone')}
        needsDays
        double
        run={({ reason, days }) =>
          manageSubscriptionAction({ action: 'extend', subscriptionId, reason, days: days ?? 0 })
        }
      />
      <ReasonedAction
        hidden={status !== 'suspended'}
        label={t('reinstate')}
        icon="check"
        title={t('reinstateTitle')}
        text={t('reinstateText')}
        doneMessage={t('reinstateDone')}
        run={({ reason }) => manageSubscriptionAction({ action: 'reinstate', subscriptionId, reason })}
      />
      <ReasonedAction
        hidden={status !== 'active'}
        label={t('suspend')}
        icon="lock"
        title={t('suspendTitle')}
        text={t('suspendText')}
        doneMessage={t('suspendDone')}
        double
        run={({ reason }) => manageSubscriptionAction({ action: 'suspend', subscriptionId, reason })}
      />
      <ReasonedAction
        hidden={!(status === 'active' || status === 'suspended')}
        label={t('cancel')}
        icon="close"
        variant="danger"
        title={t('cancelTitle')}
        text={t('cancelText')}
        doneMessage={t('cancelDone')}
        double
        run={({ reason }) => manageSubscriptionAction({ action: 'cancel', subscriptionId, reason })}
      />
    </div>
  );
}
