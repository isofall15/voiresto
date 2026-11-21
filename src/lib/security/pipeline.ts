import 'server-only';
import { z } from 'zod';
import { auditLog } from './audit';
import {
  AppError,
  ForbiddenError,
  InvalidOriginError,
  RateLimitedError,
  ValidationError,
  newErrorId,
  toErrorCode,
  type ErrorCode,
} from './errors';
import {
  assertRestaurantOwnership,
  requirePermission,
  requireRole,
  requireUser,
  type AuthContext,
} from './guards';
import { logger } from './logger';
import type { AppRole, PermissionCode } from './permissions';
import { enforceRateLimit, type RateLimitRule } from './rate-limit';
import { getHmacKey, getRateLimiter, type RequestContext } from './services';

/**
 * Étapes communes aux actions serveur (`safeAction`) et aux routes API (`safeRoute`). Chaque étape est une fonction
 * simple et testée ; les deux enveloppes ne font que les enchaîner dans le même ordre :
 *
 *   limitation de débit → authentification et permissions → validation Zod → propriété → exécution → audit
 *   → conversion de toute erreur en réponse générique.
 */

/** Droit d'accès déclaré par l'action : OBLIGATOIRE, jamais implicite. */
export type Access<TInput = never> =
  | { kind: 'public' }
  | { kind: 'user' }
  | { kind: 'role'; role: AppRole }
  | { kind: 'permission'; permission: PermissionCode }
  /** Propriétaire du restaurant désigné par l'entrée VALIDÉE (404 sinon). */
  | { kind: 'owner'; restaurantId: (input: TInput) => string };

/** Contexte d'authentification selon le droit déclaré : nul pour une action publique. */
export type AuthFor<A> = A extends { kind: 'public' } ? null : AuthContext;

/** Réponse d'erreur générique : un code traduisible et un identifiant de corrélation, jamais de détail technique. */
export type ActionError = {
  code: ErrorCode;
  errorId: string;
  /** Pour « RATE_LIMITED » : secondes avant de réessayer. */
  retryAfterSeconds?: number;
  /** Pour « VALIDATION » : codes de problème par champ (« too_small »...), jamais les valeurs reçues. */
  fieldErrors?: Record<string, string[]>;
};

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: ActionError };

/** Description d'une action sensible à consigner dans `audit_logs`. */
export type AuditSpec<TInput, TResult> = {
  /** « ressource.verbe » : `restaurant.suspend`. */
  action: string;
  resourceType: string;
  resourceId?: (input: TInput | undefined, result: TResult | undefined) => string | undefined;
};

/** Schéma strict exigé : tout champ inconnu doit être refusé (docs/security.md, section 3). */
export function assertStrictSchema(schema: z.ZodType, name: string): void {
  const def = (
    schema as unknown as {
      _zod: { def: { type: string; catchall?: { _zod: { def: { type: string } } } } };
    }
  )._zod.def;
  if (def.type === 'object' && def.catchall?._zod.def.type !== 'never') {
    throw new Error(`Le schéma de « ${name} » n'est pas strict : utiliser z.strictObject(...).`);
  }
}

/** Valide l'entrée avec le schéma ; lève `ValidationError` avec des CODES de problème par champ. */
export function validateInput<TSchema extends z.ZodType>(
  schema: TSchema,
  raw: unknown,
): z.output<TSchema> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;

  const fieldErrors: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) {
    const path = issue.path.length > 0 ? issue.path.join('.') : '_';
    // Une règle personnalisée porte son code dans `message` (« too_short »...) ; les autres ont leur code Zod.
    (fieldErrors[path] ??= []).push(issue.code === 'custom' ? issue.message : issue.code);
  }
  throw new ValidationError(fieldErrors);
}

/** Refuse une requête que le navigateur déclare « cross-site » (Fetch Metadata) : défense en profondeur CSRF. */
export function assertNotCrossSite(context: RequestContext): void {
  if (context.fetchSite === 'cross-site') throw new InvalidOriginError('Requête cross-site');
}

/** Applique la limitation de débit de l'action (clé : règle, route, identifiant condensé, IP condensée). */
export async function applyRateLimit(
  context: RequestContext,
  rule: RateLimitRule,
  route: string,
  identifier?: string,
): Promise<void> {
  await enforceRateLimit({
    limiter: getRateLimiter(),
    rule,
    route,
    ip: context.ip,
    identifier,
    hmacKey: getHmacKey(),
  });
}

/** Authentifie et autorise selon le droit déclaré (avant la validation). Retourne le contexte, nul si public. */
export async function authorize<TInput>(access: Access<TInput>): Promise<AuthContext | null> {
  switch (access.kind) {
    case 'public':
      return null;
    case 'user':
    case 'owner':
      // La propriété dépend de l'entrée : elle est vérifiée après la validation (`authorizeOwnership`).
      return requireUser();
    case 'role':
      return requireRole(access.role);
    case 'permission':
      return requirePermission(access.permission);
    default:
      // Un droit inconnu refuse tout : jamais d'accès par omission.
      throw new ForbiddenError('Droit d’accès non reconnu');
  }
}

/** Vérifie la propriété du restaurant désigné par l'entrée validée, si l'action la déclare. */
export async function authorizeOwnership<TInput>(
  access: Access<TInput>,
  auth: AuthContext | null,
  input: TInput,
): Promise<void> {
  if (access.kind !== 'owner') return;
  if (!auth) throw new ForbiddenError('Contexte d’authentification absent');
  await assertRestaurantOwnership(auth, access.restaurantId(input));
}

/** Écrit l'audit d'une action sensible. N'interrompt jamais la réponse : un échec est journalisé par `auditLog`. */
export async function recordAudit<TInput, TResult>(
  spec: AuditSpec<TInput, TResult> | undefined,
  outcome: 'success' | 'denied' | 'error',
  details: {
    context: RequestContext;
    auth: AuthContext | null;
    input?: TInput;
    result?: TResult;
  },
): Promise<void> {
  if (!spec) return;
  try {
    const resourceId = spec.resourceId?.(details.input, details.result);
    await auditLog({
      action: spec.action,
      resourceType: spec.resourceType,
      outcome,
      ...(resourceId ? { resourceId } : {}),
      ...(details.auth
        ? { actorId: details.auth.userId, actorRole: highestRole(details.auth) }
        : {}),
      requestId: details.context.requestId,
      ipHash: details.context.ipHash,
    });
  } catch (error) {
    // Une entrée d'audit invalide est une erreur de programmation : journalisée, sans casser la réponse.
    logger.error('audit_entry_invalid', {
      action: spec.action,
      requestId: details.context.requestId,
      cause: error,
    });
  }
}

const ROLE_ORDER: AppRole[] = ['superadmin', 'admin', 'restaurateur', 'visitor'];

/** Rôle le plus élevé d'une liste de rôles, consigné comme « rôle de l'acteur » dans l'audit. */
export function highestRoleOf(roles: readonly AppRole[]): AppRole {
  return ROLE_ORDER.find((role) => roles.includes(role)) ?? 'visitor';
}

/** Rôle le plus élevé du compte authentifié. */
export function highestRole(auth: AuthContext): AppRole {
  return highestRoleOf(auth.roles);
}

/**
 * Convertit n'importe quelle erreur en réponse générique. Les erreurs attendues (`AppError`) gardent leur code ;
 * toutes les autres deviennent « INTERNAL ». L'erreur d'origine est journalisée avec l'identifiant de corrélation,
 * jamais renvoyée au client.
 */
export function toActionError(
  error: unknown,
  details: { route: string; requestId: string },
): ActionError {
  const errorId = newErrorId();
  const code = toErrorCode(error);

  if (error instanceof AppError) {
    logger.info('request_rejected', {
      route: details.route,
      code,
      errorId,
      requestId: details.requestId,
      cause: error.message,
    });
  } else {
    logger.error('request_failed', {
      route: details.route,
      errorId,
      requestId: details.requestId,
      cause: error,
    });
  }

  const result: ActionError = { code, errorId };
  if (error instanceof RateLimitedError) result.retryAfterSeconds = error.retryAfterSeconds;
  if (error instanceof ValidationError) result.fieldErrors = error.fieldErrors;
  return result;
}

/** Résultat d'audit selon le code d'erreur : refus d'accès (denied), erreur interne (error), sinon rien. */
export function auditOutcomeFor(code: ErrorCode): 'denied' | 'error' | null {
  if (
    code === 'FORBIDDEN' ||
    code === 'NOT_FOUND' ||
    code === 'UNAUTHENTICATED' ||
    code === 'INVALID_ORIGIN'
  ) {
    return 'denied';
  }
  if (code === 'INTERNAL') return 'error';
  return null;
}
