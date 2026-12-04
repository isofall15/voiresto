'use server';

import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readWriteError } from '../../services/admin-rpc';
import { levelSchema, newUnitSchema, unitSchema } from '../schemas/geography';
import { refreshGeography } from '../services/refresh';

/** Source inscrite sur une zone ajoutée à la main : aucune donnée sans origine. */
const MANUAL_SOURCE = 'administration';

/** Libellés d'un niveau et sa correspondance avec la hiérarchie de la plateforme (« geography:manage »). */
export const saveLevelAction = safeAction({
  name: 'admin.country_level',
  access: { kind: 'permission', permission: 'geography:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: levelSchema,
  audit: {
    action: 'admin.country_level',
    resourceType: 'country',
    resourceId: (input) => input?.countryId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { data, error } = await auth.supabase
      .from('country_admin_levels')
      .update({
        labels: input.labels,
        hierarchy_level: input.hierarchyLevel,
        is_required: input.isRequired,
      })
      .eq('id', input.levelId)
      .eq('country_id', input.countryId)
      .select('id');
    // Une correspondance ne sert qu'à un niveau par pays (index unique).
    if (error?.code === '23505') return { outcome: 'hierarchy_taken' };
    if (error) readWriteError(error, 'Niveau administratif');
    if (data.length === 0) return { outcome: 'not_found' };
    refreshGeography();
    return { outcome: 'done' };
  },
});

/** Correction du nom d'une zone, ou retrait des listes (la zone et les restaurants qui s'y rattachent restent). */
export const saveUnitAction = safeAction({
  name: 'admin.area_change',
  access: { kind: 'permission', permission: 'geography:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: unitSchema,
  audit: {
    action: 'admin.area_change',
    resourceType: 'administrative_region',
    resourceId: (input) => input?.unitId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { data, error } = await auth.supabase
      .from('administrative_regions')
      .update({ name: input.name, is_active: input.active })
      .eq('id', input.unitId)
      .eq('country_id', input.countryId)
      .select('id');
    if (error) readWriteError(error, 'Correction d’une zone');
    if (data.length === 0) return { outcome: 'not_found' };
    refreshGeography();
    return { outcome: 'done' };
  },
});

/** Ajout d'une zone ; la base vérifie que son niveau est plus bas que celui de la zone parente, dans le même pays. */
export const createUnitAction = safeAction({
  name: 'admin.area_create',
  access: { kind: 'permission', permission: 'geography:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: newUnitSchema,
  audit: {
    action: 'admin.area_create',
    resourceType: 'country',
    resourceId: (input) => input?.countryId,
  },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const { error } = await auth.supabase.from('administrative_regions').insert({
      country_id: input.countryId,
      parent_id: input.parentId,
      level_id: input.levelId,
      name: input.name,
      source: MANUAL_SOURCE,
      data_version: new Date().toISOString().slice(0, 10),
    });
    if (error) readWriteError(error, 'Ajout d’une zone');
    refreshGeography();
    return { outcome: 'done' };
  },
});
