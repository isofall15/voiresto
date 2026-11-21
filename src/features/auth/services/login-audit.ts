import 'server-only';
import { auditLog, type AuditEntry } from '@/lib/security/audit';
import { normalizeIdentifier } from '@/lib/security/hash';
import { logger } from '@/lib/security/logger';
import type { AppRole } from '@/lib/security/permissions';
import { highestRoleOf } from '@/lib/security/pipeline';
import { getRequestContext, hashWithServerKey } from '@/lib/security/services';

/**
 * Entrées du journal d'audit propres à la connexion (prompt 11). Jamais d'adresse e-mail ni de mot de passe : l'acteur est
 * désigné par son identifiant, le compte VISÉ par un échec par une empreinte HMAC de son adresse (`subjectHash`), l'appelant
 * par l'empreinte de son adresse IP. Une écriture qui échoue est journalisée (par `auditLog`) et n'interrompt jamais la réponse.
 */

async function write(entry: AuditEntry): Promise<void> {
  try {
    await auditLog(entry);
  } catch (error) {
    // Une entrée invalide est une erreur de programmation : journalisée, sans casser la connexion.
    logger.error('audit_entry_invalid', { action: entry.action, requestId: entry.requestId, cause: error });
  }
}

/** Connexion réussie : acteur, rôle le plus élevé, requête et empreinte de l'adresse IP. */
export async function auditSignedIn(params: {
  userId: string;
  roles: readonly AppRole[];
  requestId: string;
}): Promise<void> {
  const { ipHash } = await getRequestContext();
  await write({
    action: 'user.signed_in',
    resourceType: 'user',
    resourceId: params.userId,
    outcome: 'success',
    actorId: params.userId,
    actorRole: highestRoleOf(params.roles),
    requestId: params.requestId,
    ipHash,
  });
}

/** Déconnexion explicite. */
export async function auditSignedOut(params: { userId: string; requestId: string }): Promise<void> {
  const { ipHash } = await getRequestContext();
  await write({
    action: 'user.signed_out',
    resourceType: 'user',
    resourceId: params.userId,
    outcome: 'success',
    actorId: params.userId,
    requestId: params.requestId,
    ipHash,
  });
}

/**
 * Échecs de connexion RÉPÉTÉS : la dernière tentative autorisée du couple (adresse e-mail + adresse IP) vient d'échouer, le
 * suivant sera bloqué. Consigné une seule fois par fenêtre et par couple (un attaquant qui insiste ne remplit pas la table :
 * les tentatives bloquées ne passent plus par ici). Le compte visé n'est identifié que par une empreinte.
 */
export async function auditRepeatedLoginFailure(params: {
  email: string;
  requestId: string;
}): Promise<void> {
  const { ipHash } = await getRequestContext();
  await write({
    action: 'user.login_failed_repeatedly',
    resourceType: 'user',
    outcome: 'denied',
    requestId: params.requestId,
    ipHash,
    after: {
      subjectHash: hashWithServerKey(`login-subject:${normalizeIdentifier(params.email)}`),
    },
  });
}
