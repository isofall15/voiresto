import 'server-only';
import { z } from 'zod';
import { logger } from '@/lib/security/logger';
import type { createAdminClient } from '@/lib/supabase/admin';

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Rappels avant l'expiration d'un abonnement : J-7, J-3 et J-1 (phase 19). La base décide qui reçoit quoi (fonction
 * `enqueue_expiry_reminders`, horloge de la base) et garantit l'unicité : un seul rappel par abonnement, échéance, seuil et canal,
 * même si la tâche est rejouée ou lancée deux fois (clé d'unicité sur `notifications.dedupe_key`).
 *
 * Ce service boucle par lots bornés tant que la base en trouve de nouveaux à créer.
 */
const reminderBatchSchema = z.object({ candidates: z.number().int(), created: z.number().int() });

export type ReminderResult = { created: number; batches: number; rpcError?: string };

export async function enqueueExpiryReminders(
  admin: AdminClient,
  options: { batchSize?: number; maxBatches?: number } = {},
): Promise<ReminderResult> {
  const batchSize = options.batchSize ?? 500;
  const maxBatches = options.maxBatches ?? 20;
  const result: ReminderResult = { created: 0, batches: 0 };

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const response = await admin.rpc('enqueue_expiry_reminders', { p_limit: batchSize });
    if (response.error) {
      result.rpcError = response.error.code ?? 'unknown';
      logger.error('expiry_reminders_failed', { sqlState: response.error.code });
      return result;
    }
    const parsed = reminderBatchSchema.safeParse(response.data);
    if (!parsed.success) {
      result.rpcError = 'invalid_response';
      logger.error('expiry_reminders_invalid', {});
      return result;
    }
    result.batches += 1;
    result.created += parsed.data.created;
    if (parsed.data.candidates < batchSize) return result;
  }
  return result;
}
