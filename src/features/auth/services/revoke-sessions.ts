import 'server-only';
import { logger } from '@/lib/security/logger';
import type { DbClient } from '@/lib/security/identity';

/** Nombre d'essais de la révocation : un échec passager du réseau ne doit pas laisser une session ouverte. */
const REVOKE_ATTEMPTS = 3;
const REVOKE_PAUSE_MS = 250;

/**
 * Révoque TOUTES les sessions du compte SAUF celle du client donné (`signOut({ scope: 'others' })`), après un changement de
 * mot de passe (réinitialisation ou « Mon profil »). Le service d'authentification local révoque déjà les autres sessions
 * quand le mot de passe change (vérifié le 21/11/2026, GoTrue 2.197) ; cet appel explicite ne dépend pas de ce comportement
 * d'une version du service : la garantie est écrite dans l'application.
 *
 * Retourne `true` si la révocation a réussi. Un échec persistant est journalisé au niveau « error » (événement
 * `session_revocation_failed`, à superviser) et n'interrompt pas la réponse : le mot de passe est déjà changé, et refuser la
 * réponse ne rétablirait rien (un nouvel essai se heurterait à « même mot de passe »).
 */
export async function revokeOtherSessions(supabase: Pick<DbClient, 'auth'>): Promise<boolean> {
  let lastCode: string | undefined;
  for (let attempt = 1; attempt <= REVOKE_ATTEMPTS; attempt++) {
    try {
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (!error) return true;
      lastCode = error.code ?? error.name;
    } catch (cause) {
      lastCode = cause instanceof Error ? cause.name : 'erreur';
    }
    if (attempt < REVOKE_ATTEMPTS)
      await new Promise((resolve) => setTimeout(resolve, REVOKE_PAUSE_MS));
  }
  logger.error('session_revocation_failed', { attempts: REVOKE_ATTEMPTS, code: lastCode });
  return false;
}
