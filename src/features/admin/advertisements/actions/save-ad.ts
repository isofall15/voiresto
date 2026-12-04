'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminOutcome, AdminResult } from '../../schemas/outcomes';
import { readWriteError } from '../../services/admin-rpc';
import { createAdSchema, updateAdSchema, type AdFields } from '../schemas/advertisement';
import { periodBounds } from '../services/ad-rules';

/** Les colonnes écrites, à partir des champs déjà contrôlés. */
function columns(input: AdFields) {
  const { startsAt, endsAt } = periodBounds(input.startsOn, input.endsOn);
  return {
    advertiser_name: input.advertiserName,
    title: input.title,
    target_url: input.targetUrl,
    placement_code: input.placement,
    country_id: input.countryId,
    locale: input.locale,
    starts_at: startsAt,
    ends_at: endsAt,
  };
}

/** Nouvelle publicité (« ads:manage »), toujours en brouillon : on ajoute son image avant de l'activer. */
export const createAdAction = safeAction({
  name: 'admin.ad_create',
  access: { kind: 'permission', permission: 'ads:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: createAdSchema,
  audit: { action: 'admin.ad_create', resourceType: 'advertisement' },
  handler: async ({ input, auth }): Promise<{ outcome: AdminOutcome; id: string | null }> => {
    const { data, error } = await auth.supabase
      .from('advertisements')
      .insert({ ...columns(input), status: 'draft' })
      .select('id')
      .single();
    if (error) readWriteError(error, 'Création d’une publicité');
    return { outcome: 'done', id: data.id };
  },
});

/** Modification, planification et désactivation. Une publicité sans image ne peut pas être activée. */
export const updateAdAction = safeAction({
  name: 'admin.ad_update',
  access: { kind: 'permission', permission: 'ads:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: updateAdSchema,
  audit: {
    action: 'admin.ad_update',
    resourceType: 'advertisement',
    resourceId: (input) => input?.adId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const current = await auth.supabase
      .from('advertisements')
      .select('image_path')
      .eq('id', input.adId)
      .maybeSingle();
    if (current.error) readWriteError(current.error, 'Lecture d’une publicité');
    if (!current.data) return { outcome: 'not_found' };
    if (input.status === 'active' && !current.data.image_path) return { outcome: 'image_required' };

    const { data, error } = await auth.supabase
      .from('advertisements')
      .update({ ...columns(input), status: input.status })
      .eq('id', input.adId)
      .select('id');
    if (error) readWriteError(error, 'Modification d’une publicité');
    return { outcome: data.length === 0 ? 'not_found' : 'done' };
  },
});
