import 'server-only';
import { logger } from '@/lib/security/logger';
import { createStatelessClient } from '@/lib/supabase/stateless';
import { isInvalidCredentialsError, toAuthFailure } from './auth-errors';

/**
 * Contrôle du mot de passe ACTUEL d'un utilisateur connecté (changement depuis « Mon profil », prompt 12).
 *
 * La preuve est une connexion par mot de passe faite avec un client ÉPHÉMÈRE (src/lib/supabase/stateless.ts) : la session du
 * navigateur n'est pas touchée. La session ouverte pour le contrôle est révoquée tout de suite ; un échec de cette
 * révocation est journalisé (à superviser) mais ne change pas le résultat : les jetons de cette session ne quittent jamais le
 * serveur, personne ne peut s'en servir.
 *
 * L'adresse e-mail est celle du COMPTE (lue auprès du service d'authentification), jamais une valeur du navigateur. Retourne
 * `invalid` pour un mot de passe incorrect ; toute autre erreur du service (limite de débit, panne) est levée.
 */
export async function verifyCurrentPassword(
  email: string,
  password: string,
): Promise<'valid' | 'invalid'> {
  const probe = createStatelessClient();
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) {
    if (isInvalidCredentialsError(error)) return 'invalid';
    throw toAuthFailure(error);
  }

  try {
    const { error: signOutError } = await probe.auth.signOut({ scope: 'local' });
    if (signOutError)
      logger.warn('password_check_session_not_revoked', { code: signOutError.code });
  } catch (cause) {
    logger.warn('password_check_session_not_revoked', { cause });
  }
  return 'valid';
}
