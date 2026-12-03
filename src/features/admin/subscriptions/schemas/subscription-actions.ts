import { z } from 'zod';
import { reasonSchema } from '../../schemas/reason';

export const MAX_EXTENSION_DAYS = 365;

const subscriptionId = z.uuid();

export const manageSubscriptionSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('extend'),
    subscriptionId,
    reason: reasonSchema,
    days: z.number().int().min(1).max(MAX_EXTENSION_DAYS),
  }),
  z.strictObject({ action: z.literal('suspend'), subscriptionId, reason: reasonSchema }),
  z.strictObject({ action: z.literal('reinstate'), subscriptionId, reason: reasonSchema }),
  z.strictObject({ action: z.literal('cancel'), subscriptionId, reason: reasonSchema }),
]);
