import { z } from 'zod';
import { PERMISSION_CODES } from '@/lib/security/permissions';
import { ASSIGNABLE_ROLES } from '../../users/schemas/user-filters';

export const setUserRoleSchema = z.strictObject({
  userId: z.uuid(),
  role: z.enum(ASSIGNABLE_ROLES),
  granted: z.boolean(),
});

/** Permissions voulues pour un administrateur : la liste COMPLÈTE (les autres sont retirées). */
export const setUserPermissionsSchema = z.strictObject({
  userId: z.uuid(),
  permissions: z.array(z.enum(PERMISSION_CODES)).max(PERMISSION_CODES.length),
});
