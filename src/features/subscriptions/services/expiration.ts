import 'server-only';
import { z } from 'zod';
import { logger } from '@/lib/security/logger';
import type { createAdminClient } from '@/lib/supabase/admin';

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Expiration des abonnements échus (phase 19, cahier des charges 6.3). TOUTE la logique d'état est dans la base
 * (`expire_due_subscriptions` : horloge de la base, verrou « FOR UPDATE SKIP LOCKED », point de sauvegarde par ligne, audit,
 * notifications, recalcul de la visibilité) ; ce service ne fait que la boucler par lots bornés et rapporter le résultat.
 *
 * Fiabilité :
 *  - idempotent : rejouer ne trouve plus rien (un abonnement expiré n'est plus « actif ») ;
 *  - reprenable : une ligne en échec garde son statut et reste due ; elle est exclue du RESTE de cette exécution (pour ne pas
 *    bloquer les suivantes) et reprise à la prochaine ;
 *  - borné : un nombre maximal de lots et une heure limite ; si elles sont atteintes, `truncated` est vrai et la suite sera traitée
 *    à la prochaine exécution (rien n'est perdu : l'état est dans les données).
 */
const batchSchema = z.object({
  scanned: z.number().int(),
  processed: z.number().int(),
  failed: z.number().int(),
  failed_ids: z.array(z.uuid()),
  error_codes: z.array(z.string()),
  slugs: z.array(z.string()),
});

export type ExpirationResult = {
  processed: number;
  failed: number;
  /** Codes d'erreur SQLSTATE rencontrés (jamais de message ni de valeur). */
  errorCodes: string[];
  /** Identifiants d'URL des restaurants désactivés : pour invalider leurs pages publiques (information publique). */
  slugs: string[];
  batches: number;
  /** Vrai si la boucle s'est arrêtée avant d'avoir vu toutes les lignes dues (limite de lots ou de temps). */
  truncated: boolean;
  /** Code d'erreur de l'appel à la base, si un lot entier a échoué (panne de base). */
  rpcError?: string;
};

export type ExpireOptions = {
  requestId: string;
  batchSize?: number;
  maxBatches?: number;
  /** Heure limite (millisecondes depuis 1970) : on n'ouvre pas de nouveau lot au-delà. */
  deadlineMs?: number;
  now?: () => number;
};

export async function expireDueSubscriptions(
  admin: AdminClient,
  options: ExpireOptions,
): Promise<ExpirationResult> {
  const batchSize = options.batchSize ?? 100;
  const maxBatches = options.maxBatches ?? 50;
  const now = options.now ?? Date.now;
  const deadline = options.deadlineMs ?? Number.POSITIVE_INFINITY;

  const result: ExpirationResult = {
    processed: 0,
    failed: 0,
    errorCodes: [],
    slugs: [],
    batches: 0,
    truncated: false,
  };
  const failedIds: string[] = [];
  const codes = new Set<string>();

  for (let batch = 0; batch < maxBatches; batch += 1) {
    if (now() >= deadline) {
      result.truncated = true;
      break;
    }

    const response = await admin.rpc('expire_due_subscriptions', {
      p_batch_size: batchSize,
      p_exclude: [...failedIds],
      p_request_id: options.requestId,
    });
    if (response.error) {
      result.rpcError = response.error.code ?? 'unknown';
      logger.error('subscription_expiration_failed', {
        sqlState: response.error.code,
        requestId: options.requestId,
      });
      break;
    }
    const parsed = batchSchema.safeParse(response.data);
    if (!parsed.success) {
      result.rpcError = 'invalid_response';
      logger.error('subscription_expiration_invalid', { requestId: options.requestId });
      break;
    }

    const data = parsed.data;
    result.batches += 1;
    result.processed += data.processed;
    result.failed += data.failed;
    result.slugs.push(...data.slugs);
    failedIds.push(...data.failed_ids);
    for (const code of data.error_codes) codes.add(code);

    // Un lot qui n'est pas plein : il n'y a plus rien à traiter.
    if (data.scanned < batchSize) {
      result.errorCodes = [...codes];
      return result;
    }
  }

  // Sortie de boucle sans lot incomplet : limite de lots, délai ou panne de base.
  if (result.rpcError === undefined) result.truncated = true;
  result.errorCodes = [...codes];
  return result;
}
