import type { IconName } from '@/components/ui/icon-data';
import type { PermissionCode } from '@/lib/security/permissions';

/** Rubriques de l'espace d'administration. Chaque rubrique n'est proposée qu'à qui détient sa permission. */
export type AdminSection = {
  key: 'users' | 'restaurants' | 'moderation' | 'subscriptions' | 'payments' | 'stats' | 'audit';
  href:
    | '/admin/users'
    | '/admin/restaurants'
    | '/admin/moderation'
    | '/admin/subscriptions'
    | '/admin/payments'
    | '/admin/stats'
    | '/admin/audit';
  permission: PermissionCode;
  icon: IconName;
};

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { key: 'users', href: '/admin/users', permission: 'users:read', icon: 'user' },
  { key: 'restaurants', href: '/admin/restaurants', permission: 'restaurants:read_all', icon: 'restaurant' },
  { key: 'moderation', href: '/admin/moderation', permission: 'restaurants:moderate', icon: 'eye' },
  { key: 'subscriptions', href: '/admin/subscriptions', permission: 'subscriptions:read_all', icon: 'check' },
  { key: 'payments', href: '/admin/payments', permission: 'payments:read_all', icon: 'creditCard' },
  { key: 'stats', href: '/admin/stats', permission: 'stats:read', icon: 'info' },
  { key: 'audit', href: '/admin/audit', permission: 'audit:read', icon: 'clock' },
];
