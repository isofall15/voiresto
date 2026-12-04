import { z } from 'zod';
import { uuidSchema } from '@/lib/validation';
import { reasonSchema } from '../../schemas/reason';

/** Mises en avant affichées par page. */
export const SPONSORSHIPS_PAGE_SIZE = 20;
/** Restaurants proposés pour une offre (affiner le nom au-delà). */
export const CANDIDATES_LIMIT = 10;

export const grantSponsorshipSchema = z.strictObject({ restaurantId: uuidSchema, reason: reasonSchema });
export const endSponsorshipSchema = z.strictObject({ sponsorshipId: uuidSchema, reason: reasonSchema });
