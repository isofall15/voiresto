import type { PermissionCode } from '@/lib/security/permissions';

type KeyOf<Code> = Code extends `${infer Resource}:${infer Operation}` ? `${Resource}_${Operation}` : never;

/** Clé de traduction d'un code de permission : « users:read » devient « users_read ». */
export type PermissionKey = KeyOf<PermissionCode>;

export function permissionKey(code: PermissionCode): PermissionKey {
  return code.replace(':', '_') as PermissionKey;
}
