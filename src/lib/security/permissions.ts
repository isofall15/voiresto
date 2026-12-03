import type { Database } from '@/lib/supabase/database.types';

/** Rôles applicatifs, tels que définis par le type énuméré `app_role` de la base. */
export type AppRole = Database['public']['Enums']['app_role'];

/**
 * Catalogue des permissions (docs/roles-permissions.md, section 4). Cette liste est la copie TypeScript de la table
 * `permissions` : un test compare les deux (migration `permissions_catalog`), pour qu'un code de permission mal
 * orthographié soit refusé à la compilation et qu'une permission ajoutée en base ne soit pas oubliée ici.
 */
export const PERMISSION_CODES = [
  'users:read',
  'users:suspend',
  'users:delete',
  'roles:manage',
  'permissions:grant',
  'restaurants:read_all',
  'restaurants:moderate',
  'restaurants:activate',
  'restaurants:suspend',
  'restaurants:deactivate',
  'restaurants:delete',
  'menus:read_all',
  'menus:moderate',
  'geography:manage',
  'subscriptions:read_all',
  'subscriptions:manage',
  'payments:read_all',
  'payments:refund',
  'pricing:manage',
  'ads:manage',
  'settings:manage',
  'settings:manage_sensitive',
  'stats:read',
  'audit:read',
  'webhooks:read',
  'exports:create',
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];
