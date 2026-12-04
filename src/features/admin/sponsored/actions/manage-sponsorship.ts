'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readAdminRpc } from '../../services/admin-rpc';
import { endSponsorshipSchema, grantSponsorshipSchema } from '../schemas/sponsorship';

/**
 * Offrir ou arrêter une mise en avant (« ads:manage »), motif obligatoire. La base contrôle l'éligibilité et la transition,
 * fixe la période (un mois, à la suite d'une mise en avant en cours) et écrit le journal avec le motif.
 */
export const grantSponsorshipAction = safeAction({
  name: 'admin.sponsorship-grant',
  access: { kind: 'permission', permission: 'ads:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: grantSponsorshipSchema,
  audit: {
    action: 'admin.sponsorship_change',
    resourceType: 'restaurant',
    resourceId: (input) => input?.restaurantId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { outcome } = readAdminRpc(
      await auth.supabase.rpc('admin_grant_sponsorship', {
        p_restaurant_id: input.restaurantId,
        p_reason: input.reason,
      }),
      'Offre d’une mise en avant',
    );
    return { outcome };
  },
});

export const endSponsorshipAction = safeAction({
  name: 'admin.sponsorship-end',
  access: { kind: 'permission', permission: 'ads:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: endSponsorshipSchema,
  audit: {
    action: 'admin.sponsorship_change',
    resourceType: 'sponsorship',
    resourceId: (input) => input?.sponsorshipId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { outcome } = readAdminRpc(
      await auth.supabase.rpc('admin_end_sponsorship', {
        p_sponsorship_id: input.sponsorshipId,
        p_reason: input.reason,
      }),
      'Arrêt d’une mise en avant',
    );
    return { outcome };
  },
});
