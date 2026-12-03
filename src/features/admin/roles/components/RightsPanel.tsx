import { getTranslations } from 'next-intl/server';
import { Alert } from '@/components/ui/Alert';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { DbClient } from '@/lib/security/identity';
import type { UserDetail } from '../../users/types/user';
import { isOnlySuperadmin, listGrantablePermissions } from '../queries/role-context';
import { PermissionsForm } from './PermissionsForm';
import { RoleControls } from './RoleControls';

type RightsPanelProps = {
  supabase: DbClient;
  user: UserDetail;
  /** Le compte connecté peut accorder des permissions (« permissions:grant »). */
  canGrant: boolean;
};

/** Rôles et permissions d'un compte, affichés au superadministrateur seulement. */
export async function RightsPanel({ supabase, user, canGrant }: RightsPanelProps) {
  const t = await getTranslations('admin.roles');
  const isAdmin = user.roles.includes('admin');
  const [lastSuperadmin, grantable] = await Promise.all([
    user.roles.includes('superadmin') ? isOnlySuperadmin(supabase) : Promise.resolve(false),
    canGrant && isAdmin ? listGrantablePermissions(supabase) : Promise.resolve([]),
  ]);

  return (
    <section aria-labelledby="rights-title" className="flex flex-col gap-4">
      <Heading level={2} id="rights-title">
        {t('title')}
      </Heading>
      <Text>{t('intro')}</Text>
      <RoleControls userId={user.id} roles={user.roles} lastSuperadmin={lastSuperadmin} />

      {user.roles.includes('superadmin') ? <Alert tone="info">{t('superadminAll')}</Alert> : null}

      {canGrant && isAdmin && user.permissions ? (
        <Card>
          <CardBody>
            <Heading level={3}>{t('permissionsTitle')}</Heading>
            <PermissionsForm
              userId={user.id}
              grantable={grantable}
              held={user.permissions}
            />
          </CardBody>
        </Card>
      ) : null}
    </section>
  );
}
