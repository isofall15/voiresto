import 'server-only';
import { unstable_rethrow } from 'next/navigation';
import type { z } from 'zod';
import { clientEnv } from '@/lib/env/client';
import { checkOrigin, hasExpectedContentType, isMutatingMethod } from './csrf';
import {
  HTTP_STATUS,
  InvalidOriginError,
  PayloadTooLargeError,
  UnsupportedMediaTypeError,
  ValidationError,
  toErrorCode,
} from './errors';
import type { AuthContext } from './guards';
import {
  applyRateLimit,
  assertStrictSchema,
  auditOutcomeFor,
  authorize,
  authorizeOwnership,
  recordAudit,
  toActionError,
  validateInput,
  type Access,
  type ActionError,
  type AuditSpec,
  type AuthFor,
} from './pipeline';
import type { RateLimitRule } from './rate-limit';
import { getRequestContext } from './services';

/**
 * `safeRoute` : l'équivalent de `safeAction` pour les routes API (« route handlers »). Même chaîne de contrôles, plus
 * ceux d'une requête HTTP :
 *
 *  - routes qui MODIFIENT l'état (POST, PUT, PATCH, DELETE) : « Origin » vérifié contre NEXT_PUBLIC_SITE_URL, type de
 *    contenu attendu exigé (`application/json` par défaut), taille du corps bornée ;
 *  - routes de LECTURE (GET) : paramètres d'URL validés par le même schéma strict ;
 *  - réponses d'erreur génériques `{ error: { code, errorId } }` avec le bon code HTTP, `Retry-After` pour 429 et
 *    `Cache-Control: no-store` ; aucun en-tête CORS (les routes sont same-origin, voir cors.ts) ;
 *  - les webhooks et tâches planifiées n'utilisent PAS cette enveloppe pour l'origine : ils vérifient une signature
 *    ou un secret (voir csrf.ts).
 */
const DEFAULT_MAX_BODY_BYTES = 64 * 1024;

export type SafeRouteConfig<
  TSchema extends z.ZodType,
  TResult,
  TAccess extends Access<z.output<TSchema>>,
> = {
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  access: TAccess;
  rateLimit: RateLimitRule;
  rateLimitIdentifier?: (rawInput: unknown) => string | undefined;
  schema: TSchema;
  /** Types de contenu acceptés pour le corps (défaut : « application/json »). */
  contentTypes?: readonly string[];
  maxBodyBytes?: number;
  audit?: AuditSpec<z.output<TSchema>, TResult>;
  handler: (args: {
    input: z.output<TSchema>;
    auth: AuthFor<TAccess>;
    requestId: string;
    request: Request;
  }) => Promise<TResult | Response>;
};

function errorResponse(error: ActionError): Response {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (error.retryAfterSeconds !== undefined)
    headers['Retry-After'] = String(error.retryAfterSeconds);
  return Response.json({ error }, { status: HTTP_STATUS[error.code], headers });
}

/** Lit le corps JSON en refusant ce qui dépasse la taille permise ; un corps vide vaut un objet vide. */
async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) throw new PayloadTooLargeError();

  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new PayloadTooLargeError();
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // Un JSON illisible est une entrée invalide, sans détail sur l'erreur de syntaxe.
    throw new ValidationError({ _: ['invalid_json'] });
  }
}

/** Paramètres d'URL sous forme d'objet (une valeur répétée devient un tableau). */
function readQuery(request: Request): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of new URL(request.url).searchParams) {
    const existing = query[key];
    if (existing === undefined) query[key] = value;
    else query[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return query;
}

export function safeRoute<
  TSchema extends z.ZodType,
  TResult,
  TAccess extends Access<z.output<TSchema>>,
>(config: SafeRouteConfig<TSchema, TResult, TAccess>): (request: Request) => Promise<Response> {
  assertStrictSchema(config.schema, config.name);
  const mutating = isMutatingMethod(config.method);

  return async (request: Request): Promise<Response> => {
    const context = await getRequestContext();
    let auth: AuthContext | null = null;
    let input: z.output<TSchema> | undefined;

    try {
      if (mutating) {
        const origin = checkOrigin({
          origin: context.origin,
          fetchSite: context.fetchSite,
          requestOrigin: new URL(request.url).origin,
          siteUrl: clientEnv.NEXT_PUBLIC_SITE_URL,
        });
        if (!origin.ok) throw new InvalidOriginError(origin.reason);
        if (!hasExpectedContentType(request.headers.get('content-type'), config.contentTypes)) {
          throw new UnsupportedMediaTypeError();
        }
      }

      let rawInput: unknown;
      if (mutating)
        rawInput = await readJsonBody(request, config.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES);
      else rawInput = readQuery(request);

      let identifier: string | undefined;
      try {
        identifier = config.rateLimitIdentifier?.(rawInput);
      } catch {
        identifier = undefined;
      }
      await applyRateLimit(context, config.rateLimit, config.name, identifier);

      auth = await authorize(config.access);
      input = validateInput(config.schema, rawInput);
      await authorizeOwnership(config.access, auth, input);

      const result = await config.handler({
        input,
        auth: auth as AuthFor<TAccess>,
        requestId: context.requestId,
        request,
      });
      await recordAudit(config.audit, 'success', {
        context,
        auth,
        input,
        ...(result instanceof Response ? {} : { result }),
      });

      if (result instanceof Response) return result;
      return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      unstable_rethrow(error);

      const outcome = auditOutcomeFor(toErrorCode(error));
      if (outcome) {
        await recordAudit(
          config.audit,
          outcome,
          input === undefined ? { context, auth } : { context, auth, input },
        );
      }
      return errorResponse(
        toActionError(error, { route: config.name, requestId: context.requestId }),
      );
    }
  };
}
