import { z } from 'zod';

export const setUserActiveSchema = z.strictObject({
  userId: z.uuid(),
  active: z.boolean(),
});
