import { z } from 'zod';
import { reasonSchema } from '../../schemas/reason';

export const REVIEW_KINDS = ['restaurant', 'manual_locality', 'photo', 'description'] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

const kind = z.enum(REVIEW_KINDS);
const id = z.uuid();

/** Une approbation n'a pas de motif ; un rejet l'exige. */
export const reviewItemSchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('approve'), kind, id }),
  z.strictObject({ decision: z.literal('reject'), kind, id, reason: reasonSchema }),
]);

export const attachLocalitySchema = z.strictObject({
  restaurantId: z.uuid(),
  unitId: z.uuid(),
  reason: reasonSchema,
});
