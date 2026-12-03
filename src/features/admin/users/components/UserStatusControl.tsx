'use client';

import { useTranslations } from 'next-intl';
import { ConfirmAction } from '../../components/ConfirmAction';
import { setUserActiveAction } from '../actions/set-user-active';

/** Suspendre un compte actif, ou réactiver un compte suspendu, avec confirmation. */
export function UserStatusControl({ userId, active }: { userId: string; active: boolean }) {
  const t = useTranslations('admin.user');

  return (
    <ConfirmAction
      label={active ? t('suspend') : t('reactivate')}
      icon={active ? 'lock' : 'check'}
      variant={active ? 'danger' : 'primary'}
      title={active ? t('confirmSuspendTitle') : t('confirmReactivateTitle')}
      text={active ? t('confirmSuspendText') : t('confirmReactivateText')}
      doneMessage={active ? t('suspendedDone') : t('reactivatedDone')}
      run={() => setUserActiveAction({ userId, active: !active })}
    />
  );
}
