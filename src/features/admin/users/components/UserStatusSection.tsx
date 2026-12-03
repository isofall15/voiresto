import { getTranslations } from 'next-intl/server';
import { Alert } from '@/components/ui/Alert';
import type { AuthContext } from '@/lib/security/guards';
import type { UserDetail } from '../types/user';
import { UserStatusControl } from './UserStatusControl';

/** Commande de suspension, ou l'explication quand elle est impossible (son propre compte, superadministrateur protégé). */
export async function UserStatusSection({ user, viewer }: { user: UserDetail; viewer: AuthContext }) {
  const t = await getTranslations('admin.user');

  if (user.id === viewer.userId) return <Alert tone="info">{t('self')}</Alert>;
  if (user.roles.includes('superadmin') && !viewer.roles.includes('superadmin')) {
    return <Alert tone="info">{t('superadminProtected')}</Alert>;
  }
  return <UserStatusControl userId={user.id} active={user.active} />;
}
