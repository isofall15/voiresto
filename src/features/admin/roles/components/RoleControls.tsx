'use client';

import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import type { AppRole } from '@/lib/security/permissions';
import { ConfirmAction } from '../../components/ConfirmAction';
import { ASSIGNABLE_ROLES } from '../../users/schemas/user-filters';
import { setUserRoleAction } from '../actions/set-user-role';

type RoleControlsProps = {
  userId: string;
  roles: AppRole[];
  /** Le compte est le seul superadministrateur : son rôle ne se retire pas. */
  lastSuperadmin: boolean;
};

/** Attribution et retrait des rôles d'un compte (superadministrateur seulement), chaque fois avec confirmation. */
export function RoleControls({ userId, roles, lastSuperadmin }: RoleControlsProps) {
  const t = useTranslations('admin.roles');
  const names = useTranslations('admin.roleNames');

  return (
    <ul className="flex flex-col gap-3">
      {ASSIGNABLE_ROLES.map((role) => {
        const held = roles.includes(role);
        const values = { role: names(role) };
        return (
          <li key={role}>
            {held && role === 'superadmin' && lastSuperadmin ? (
              <Alert tone="info">{t('lastSuperadmin')}</Alert>
            ) : (
              <ConfirmAction
                label={held ? t('revoke', values) : t('grant', values)}
                icon={held ? 'close' : 'plus'}
                title={t('confirmTitle')}
                text={held ? t('confirmRevoke', values) : t('confirmGrant', values)}
                doneMessage={t('changed')}
                run={() => setUserRoleAction({ userId, role, granted: !held })}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
