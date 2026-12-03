import type { AppRole, PermissionCode } from '@/lib/security/permissions';

export type UserSummary = {
  id: string;
  fullName: string;
  email: string;
  active: boolean;
  createdAt: string;
  roles: AppRole[];
};

export type UserPage = {
  users: UserSummary[];
  total: number;
  page: number;
  pageCount: number;
};

export type UserDetail = UserSummary & {
  phone: string | null;
  locale: string;
  /** Permissions individuelles ; nulles si le compte connecté n'a pas le droit de les lire. */
  permissions: PermissionCode[] | null;
};
