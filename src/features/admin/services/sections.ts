import type { IconName } from '@/components/ui/icon-data';
import type { PermissionCode } from '@/lib/security/permissions';

/** Rubriques de l'espace d'administration. Chaque rubrique n'est proposée qu'à qui détient sa permission. */
export type AdminSection = {
  key: 'users' | 'audit';
  href: '/admin/users' | '/admin/audit';
  permission: PermissionCode;
  icon: IconName;
};

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { key: 'users', href: '/admin/users', permission: 'users:read', icon: 'user' },
  { key: 'audit', href: '/admin/audit', permission: 'audit:read', icon: 'clock' },
];
