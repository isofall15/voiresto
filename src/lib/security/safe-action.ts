import 'server-only';
import { unstable_rethrow } from 'next/navigation';
import type { z } from 'zod';
import {
  applyRateLimit,
  assertNotCrossSite,
  assertStrictSchema,
  auditOutcomeFor,
  authorize,
  authorizeOwnership,
  recordAudit,
  toActionError,
  validateInput,
  type Access,
  type ActionResult,
  type AuditSpec,
  type AuthFor,
} from './pipeline';
import { toErrorCode } from './errors';
import type { RateLimitRule } from './rate-limit';
import { getRequestContext } from './services';
import type { AuthContext } from './guards';

export type { Access, ActionError, ActionResult, AuditSpec } from './pipeline';

/**
 * `safeAction` : enveloppe OBLIGATOIRE de toute action serveur (docs/security.md, section 3). Aucune action ne s'en
 * dispense : elle déclare son droit d'accès, sa limite de débit et son schéma, et l'enveloppe fait le reste, toujours
 * dans le même ordre :
 *
 *   1. refus d'une requête « cross-site » (CSRF, en plus du contrôle d'origine de Next.js) ;
 *   2. limitation de débit (clé : règle, action, identifiant condensé, IP condensée) ;
 *   3. authentification et permissions déclarées (`access`) ;
 *   4. validation Zod STRICTE de l'entrée (tout champ inconnu est refusé) ;
 *   5. propriété de la ressource, si l'action la déclare (`access.kind === 'owner'`) ;
 *   6. exécution du traitement ;
 *   7. journal d'audit, si l'action est sensible (`audit`), y compris les refus ;
 *   8. conversion de toute erreur en réponse générique : un code traduisible et un identifiant de corrélation,
 *      jamais de message technique. L'erreur d'origine est écrite dans les journaux du serveur avec le même identifiant.
 *
 * Le résultat est typé : `{ ok: true, data }` ou `{ ok: false, error: { code, errorId, ... } }`. Les redirections et
 * les « introuvable » de Next.js (`redirect()`, `notFound()`) traversent l'enveloppe sans être interceptés.
 *
 * Exemple :
 *   export const suspendRestaurant = safeAction({
 *     name: 'restaurant.suspend',
 *     access: { kind: 'permission', permission: 'restaurants:suspend' },
 *     rateLimit: RATE_LIMIT_RULES.admin,
 *     schema: z.strictObject({ restaurantId: uuidSchema }),
 *     audit: { action: 'restaurant.suspend', resourceType: 'restaurant', resourceId: (input) => input?.restaurantId },
 *     handler: async ({ input, auth }) => { ... },
 *   });
 */
export type SafeActionConfig<
  TSchema extends z.ZodType,
  TResult,
  TAccess extends Access<z.output<TSchema>>,
> = {
  /** Nom stable de l'action (journaux, clé de limitation). */
  name: string;
  access: TAccess;
  rateLimit: RateLimitRule;
  /** Identifiant de saisie pour la clé de limitation (e-mail...), extrait de l'entrée BRUTE sans la faire confiance. */
  rateLimitIdentifier?: (rawInput: unknown) => string | undefined;
  schema: TSchema;
  audit?: AuditSpec<z.output<TSchema>, TResult>;
  handler: (args: {
    input: z.output<TSchema>;
    auth: AuthFor<TAccess>;
    requestId: string;
  }) => Promise<TResult>;
};

export function safeAction<
  TSchema extends z.ZodType,
  TResult,
  TAccess extends Access<z.output<TSchema>>,
>(
  config: SafeActionConfig<TSchema, TResult, TAccess>,
): (rawInput: unknown) => Promise<ActionResult<TResult>> {
  // Erreur de programmation détectée au chargement du module, pas à la première requête.
  assertStrictSchema(config.schema, config.name);

  return async (rawInput: unknown): Promise<ActionResult<TResult>> => {
    const context = await getRequestContext();
    let auth: AuthContext | null = null;
    let input: z.output<TSchema> | undefined;

    try {
      assertNotCrossSite(context);

      let identifier: string | undefined;
      try {
        identifier = config.rateLimitIdentifier?.(rawInput);
      } catch {
        // Une saisie malformée ne doit pas empêcher la limitation : elle retombe sur « anonyme ».
        identifier = undefined;
      }
      await applyRateLimit(context, config.rateLimit, config.name, identifier);

      auth = await authorize(config.access);
      input = validateInput(config.schema, rawInput);
      await authorizeOwnership(config.access, auth, input);

      const data = await config.handler({
        input,
        auth: auth as AuthFor<TAccess>,
        requestId: context.requestId,
      });

      await recordAudit(config.audit, 'success', { context, auth, input, result: data });
      return { ok: true, data };
    } catch (error) {
      // redirect() et notFound() de Next.js sont des exceptions de contrôle : on les laisse passer.
      unstable_rethrow(error);

      const outcome = auditOutcomeFor(toErrorCode(error));
      if (outcome) {
        await recordAudit(
          config.audit,
          outcome,
          input === undefined ? { context, auth } : { context, auth, input },
        );
      }
      return {
        ok: false,
        error: toActionError(error, { route: config.name, requestId: context.requestId }),
      };
    }
  };
}
