'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readWriteError } from '../../services/admin-rpc';
import { countryNamesSchema, countryStatusSchema } from '../schemas/geography';
import { refreshGeography } from '../services/refresh';

/**
 * Ouverture ou fermeture d'un pays, et correction de ses noms (« geography:manage »). La base journalise chaque écriture ;
 * les listes publiques prennent le changement en compte immédiatement.
 */
export const setCountryStatusAction = safeAction({
  name: 'admin.country_status',
  access: { kind: 'permission', permission: 'geography:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: countryStatusSchema,
  audit: {
    action: 'admin.country_status',
    resourceType: 'country',
    resourceId: (input) => input?.countryId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { data, error } = await auth.supabase
      .from('countries')
      .update({ is_active: input.active })
      .eq('id', input.countryId)
      .select('id');
    if (error) readWriteError(error, 'Ouverture d’un pays');
    if (data.length === 0) return { outcome: 'not_found' };
    refreshGeography();
    return { outcome: 'done' };
  },
});

export const saveCountryNamesAction = safeAction({
  name: 'admin.country_names',
  access: { kind: 'permission', permission: 'geography:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: countryNamesSchema,
  audit: {
    action: 'admin.country_names',
    resourceType: 'country',
    resourceId: (input) => input?.countryId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { data, error } = await auth.supabase
      .from('countries')
      .update({ names: input.names })
      .eq('id', input.countryId)
      .select('id');
    if (error) readWriteError(error, 'Noms d’un pays');
    if (data.length === 0) return { outcome: 'not_found' };
    refreshGeography();
    return { outcome: 'done' };
  },
});
