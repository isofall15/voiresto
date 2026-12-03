import type { AuthError } from '@supabase/supabase-js';
import { RateLimitedError, ValidationError } from '@/lib/security/errors';

/**
 * Traduction des erreurs du service d'authentification (Supabase Auth, « GoTrue ») en erreurs typées de la couche de
 * sécurité. Le message d'origine n'est jamais renvoyé au navigateur : seul un code traduisible l'est.
 */

/** Attente suggérée quand le service d'authentification limite lui-même le débit (il ne dit pas combien de temps). */
const SERVICE_RETRY_SECONDS = 60;

/**
 * Mauvais code OU code expiré : le service répond la même erreur (« otp_expired », statut 403) dans les deux cas, par
 * prudence. L'application les distingue elle-même avec l'heure d'envoi du code (voir otp.ts).
 */
export function isInvalidCodeError(error: AuthError): boolean {
  return error.code === 'otp_expired';
}

/**
 * Connexion refusée : adresse inconnue OU mot de passe incorrect. Le service répond la même erreur (« invalid_credentials »,
 * statut 400) dans les deux cas, et l'application ne les distingue jamais non plus : un message unique, qui ne révèle pas
 * l'existence du compte.
 */
export function isInvalidCredentialsError(error: AuthError): boolean {
  return error.code === 'invalid_credentials';
}

/**
 * Adresse pas encore vérifiée (« email_not_confirmed »). Le service ne la renvoie que si le MOT DE PASSE est correct : elle
 * ne révèle donc rien à quelqu'un qui n'est pas le titulaire du compte.
 */
export function isEmailNotConfirmedError(error: AuthError): boolean {
  return error.code === 'email_not_confirmed';
}

/** Adresse déjà inscrite (compte vérifié) : le service le dit ; l'application ne doit jamais le répéter au navigateur. */
export function isAlreadyRegisteredError(error: AuthError): boolean {
  return error.code === 'user_already_exists' || error.code === 'email_exists';
}

/**
 * Erreur à lever pour une réponse d'erreur du service d'authentification. Les cas attendus deviennent des erreurs
 * typées (limite de débit, validation) ; tout le reste devient une erreur ordinaire, qui sera masquée au navigateur
 * (code « INTERNAL » et identifiant de corrélation) et journalisée côté serveur. Le message ne contient que le statut
 * et le code du service : jamais l'adresse e-mail ni le mot de passe.
 */
export function toAuthFailure(error: AuthError): Error {
  const code = error.code ?? '';

  if (
    error.status === 429 ||
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit'
  ) {
    return new RateLimitedError(
      SERVICE_RETRY_SECONDS,
      `Limite du service d'authentification (statut ${error.status ?? 'inconnu'}, code ${code || 'inconnu'})`,
    );
  }
  if (code === 'weak_password') return new ValidationError({ password: ['too_weak'] });
  // Nouveau mot de passe identique à l'ancien (réinitialisation, « Mon profil ») : erreur de champ, le service répond 422.
  if (code === 'same_password') return new ValidationError({ password: ['same_as_current'] });
  // Compte protégé par la double authentification et session à un seul facteur : le service refuse le changement (« Mon
  // profil » avant la saisie du code, ou réinitialisation par e-mail, qui ne suffit pas à elle seule).
  if (code === 'insufficient_aal') {
    return new ValidationError({ password: ['second_factor_required'] });
  }
  if (code === 'email_address_invalid' || code === 'validation_failed') {
    return new ValidationError({ email: ['invalid'] });
  }
  return new Error(
    `Échec du service d'authentification (statut ${error.status ?? 'inconnu'}, code ${code || 'inconnu'})`,
  );
}
