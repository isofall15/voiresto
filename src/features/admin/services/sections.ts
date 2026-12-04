import type { IconName } from '@/components/ui/icon-data';
import type { PermissionCode } from '@/lib/security/permissions';

/** Rubriques de l'espace d'administration. Chaque rubrique n'est proposée qu'à qui détient sa permission. */
type SectionKey =
  | 'users'
  | 'restaurants'
  | 'moderation'
  | 'subscriptions'
  | 'payments'
  | 'sponsored'
  | 'advertisements'
  | 'stats'
  | 'geography'
  | 'languages'
  | 'pricing'
  | 'settings'
  | 'audit';

export type AdminSection = {
  key: SectionKey;
  href: `/admin/${SectionKey}`;
  permission: PermissionCode;
  icon: IconName;
};

const section = (key: SectionKey, permission: PermissionCode, icon: IconName): AdminSection => ({
  key,
  href: `/admin/${key}`,
  permission,
  icon,
});

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  section('users', 'users:read', 'user'),
  section('restaurants', 'restaurants:read_all', 'restaurant'),
  section('moderation', 'restaurants:moderate', 'eye'),
  section('subscriptions', 'subscriptions:read_all', 'check'),
  section('payments', 'payments:read_all', 'creditCard'),
  section('sponsored', 'ads:manage', 'arrowUp'),
  section('advertisements', 'ads:manage', 'camera'),
  section('stats', 'stats:read', 'info'),
  section('geography', 'geography:manage', 'location'),
  section('languages', 'settings:manage', 'pencil'),
  section('pricing', 'pricing:manage', 'basket'),
  section('settings', 'settings:manage_sensitive', 'lock'),
  section('audit', 'audit:read', 'clock'),
];
