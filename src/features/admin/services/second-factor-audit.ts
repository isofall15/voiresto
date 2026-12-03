import 'server-only';
import { auditLog } from '@/lib/security/audit';
import { logger } from '@/lib/security/logger';
import type { AppRole } from '@/lib/security/permissions';
import { highestRoleOf } from '@/lib/security/pipeline';
import { getRequestContext } from '@/lib/security/services';

/**
 * Journal de la double authentification : configuration d'une application, code accepté, code refusé. Jamais le code ni le
 * secret. Une écriture qui échoue est journalisée sans interrompre la réponse.
 */
export async function auditSecondFactor(params: {
  event: 'enrolled' | 'verified' | 'refused';
  userId: string;
  roles: readonly AppRole[];
  requestId: string;
}): Promise<void> {
  const action = {
    enrolled: 'user.mfa_enrolled',
    verified: 'user.mfa_verified',
    refused: 'user.mfa_refused',
  }[params.event];
  try {
    const { ipHash } = await getRequestContext();
    await auditLog({
      action,
      resourceType: 'user',
      resourceId: params.userId,
      outcome: params.event === 'refused' ? 'denied' : 'success',
      actorId: params.userId,
      actorRole: highestRoleOf(params.roles),
      requestId: params.requestId,
      ipHash,
    });
  } catch (error) {
    logger.error('audit_entry_invalid', { action, requestId: params.requestId, cause: error });
  }
}
