/**
 * Erreurs typées de la couche de sécurité. Chaque erreur porte un CODE stable et traduisible (voir
 * `errors.codes` dans src/messages) : le client ne reçoit jamais de message technique, seulement ce code et un
 * identifiant de corrélation avec les journaux du serveur.
 */

export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'RATE_LIMITED',
  'INVALID_ORIGIN',
  'UNSUPPORTED_MEDIA_TYPE',
  'PAYLOAD_TOO_LARGE',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Code HTTP associé à chaque code d'erreur (routes API). La validation répond 422, jamais le détail du champ. */
export const HTTP_STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 422,
  RATE_LIMITED: 429,
  INVALID_ORIGIN: 403,
  UNSUPPORTED_MEDIA_TYPE: 415,
  PAYLOAD_TOO_LARGE: 413,
  INTERNAL: 500,
};

/** Erreur attendue de la couche de sécurité : son code peut être renvoyé au client, son message jamais. */
export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, internalMessage?: string, options?: { cause?: unknown }) {
    // Le message est réservé aux journaux du serveur (il peut citer une permission, un identifiant...).
    super(internalMessage ?? code, options);
    this.name = new.target.name;
    this.code = code;
  }
}

/** Aucune identité authentifiée (jeton absent, invalide ou expiré). */
export class UnauthenticatedError extends AppError {
  constructor(internalMessage?: string) {
    super('UNAUTHENTICATED', internalMessage);
  }
}

/**
 * Session ouverte mais expirée selon la politique de l'application (inactivité trop longue, durée absolue dépassée, cookie
 * d'activité absent ou d'un autre compte : voir session-activity.ts). C'est un cas particulier de « non authentifié » : les
 * gardes et les pages le traitent comme tel (redirection vers la connexion), et la page de connexion peut dire « session
 * expirée » plutôt que de rester muette.
 */
export class SessionExpiredError extends UnauthenticatedError {
  readonly reason: 'missing' | 'wrong_user' | 'idle' | 'max_age' | 'role_changed';

  constructor(reason: 'missing' | 'wrong_user' | 'idle' | 'max_age' | 'role_changed') {
    super(`Session expirée (${reason})`);
    this.reason = reason;
  }
}

/** Identité connue mais droit insuffisant (rôle, permission, compte suspendu). */
export class ForbiddenError extends AppError {
  constructor(internalMessage?: string) {
    super('FORBIDDEN', internalMessage);
  }
}

/**
 * Administrateur identifié, mais dont la session n'a qu'un seul facteur : un cas particulier de « droit insuffisant ». Les
 * pages d'administration envoient alors vers la page de double authentification ; les actions refusent comme tout refus.
 */
export class SecondFactorRequiredError extends ForbiddenError {
  constructor() {
    super('Double authentification requise');
  }
}

/**
 * Ressource inexistante OU appartenant à un autre utilisateur : les deux cas sont indiscernables pour le client
 * (docs/security.md, section 3), afin de ne pas révéler l'existence de la ressource d'autrui.
 */
export class NotFoundError extends AppError {
  constructor(internalMessage?: string) {
    super('NOT_FOUND', internalMessage);
  }
}

/** Entrée invalide : ne porte que des codes de problème par champ (jamais les valeurs reçues). */
export class ValidationError extends AppError {
  readonly fieldErrors: Record<string, string[]>;

  constructor(fieldErrors: Record<string, string[]>) {
    super('VALIDATION', 'Entrée invalide');
    this.fieldErrors = fieldErrors;
  }
}

/** Limite de débit atteinte (ou limiteur indisponible en mode fermé). */
export class RateLimitedError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number, internalMessage?: string) {
    super('RATE_LIMITED', internalMessage);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Origine de la requête étrangère à notre domaine (protection CSRF). */
export class InvalidOriginError extends AppError {
  constructor(internalMessage?: string) {
    super('INVALID_ORIGIN', internalMessage);
  }
}

/** Type de contenu non accepté par la route (415). */
export class UnsupportedMediaTypeError extends AppError {
  constructor() {
    super('UNSUPPORTED_MEDIA_TYPE', 'Type de contenu inattendu');
  }
}

/** Corps de requête plus gros que la limite de la route (413). */
export class PayloadTooLargeError extends AppError {
  constructor() {
    super('PAYLOAD_TOO_LARGE', 'Corps de requête trop volumineux');
  }
}

/** Code d'une erreur quelconque : celui d'une AppError, « INTERNAL » pour tout le reste. */
export function toErrorCode(error: unknown): ErrorCode {
  return error instanceof AppError ? error.code : 'INTERNAL';
}

/**
 * Identifiant de corrélation : affiché à l'utilisateur, écrit dans les journaux avec l'erreur d'origine.
 * Court et lisible au téléphone, mais assez aléatoire pour ne pas être deviné (48 bits).
 */
export function newErrorId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `err_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}
