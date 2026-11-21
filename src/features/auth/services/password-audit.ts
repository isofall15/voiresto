import 'server-only';
import { auditLog, type AuditEntry } from '@/lib/security/audit';
import { logger } from '@/lib/security/logger';
import { getRequestContext } from '@/lib/security/services';

/**
 * Entrées du journal d'audit propres au changement du mot de passe (prompt 12) qui ne passent pas par l'enveloppe
 * `safeAction` (qui n'écrit que les réussites et les refus d'accès). Jamais d'adresse e-mail ni de mot de passe : l'acteur est
 * désigné par son identifiant, l'appelant par l'empreinte de son adresse IP. Une écriture qui échoue est journalisée (par
 * `auditLog`) et n'interrompt jamais la réponse.
 */

async function write(entry: AuditEntry): Promise<void> {
  try {
    await auditLog(entry);
  } catch (error) {
    // Une entrée invalide est une erreur de programmation : journalisée, sans casser la réponse.
    logger.error('audit_entry_invalid', {
      action: entry.action,
      requestId: entry.requestId,
      cause: error,
    });
  }
}

/** Mot de passe ACTUEL incorrect lors d'un changement depuis « Mon profil » : refus consigné (tentative de devinette). */
export async function auditPasswordChangeRefused(params: {
  userId: string;
  requestId: string;
}): Promise<void> {
  const { ipHash } = await getRequestContext();
  await write({
    action: 'user.password_change_failed',
    resourceType: 'user',
    resourceId: params.userId,
    outcome: 'denied',
    actorId: params.userId,
    requestId: params.requestId,
    ipHash,
  });
}
