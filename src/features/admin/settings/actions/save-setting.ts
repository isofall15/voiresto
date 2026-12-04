'use server';

import { revalidateTag } from 'next/cache';
import { PUBLIC_SETTINGS_TAG } from '@/lib/platform/public-settings';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readWriteError } from '../../services/admin-rpc';
import { saveSettingSchema } from '../schemas/platform-settings';

/**
 * Modification d'un paramètre de la plateforme (« settings:manage_sensitive », réservée au superadministrateur). La base
 * contrôle la valeur et garde l'historique (journal). La colonne « key » n'est pas modifiable : mise à jour, puis création
 * si le paramètre n'existe pas encore.
 */
export const saveSettingAction = safeAction({
  name: 'admin.setting',
  access: { kind: 'permission', permission: 'settings:manage_sensitive' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: saveSettingSchema,
  audit: { action: 'admin.setting_change', resourceType: 'platform_setting' },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const updated = await auth.supabase
      .from('platform_settings')
      .update({ value: input.value })
      .eq('key', input.key)
      .select('key');
    if (updated.error) readWriteError(updated.error, 'Modification d’un paramètre');
    if (updated.data.length === 0) {
      const inserted = await auth.supabase
        .from('platform_settings')
        .insert({ key: input.key, value: input.value, is_sensitive: true });
      if (inserted.error) readWriteError(inserted.error, 'Création d’un paramètre');
    }
    // Le nombre de photos est lu par les écrans des restaurateurs : prise d'effet immédiate.
    if (input.key === 'photos.max_per_restaurant') revalidateTag(PUBLIC_SETTINGS_TAG, { expire: 0 });
    return { outcome: 'done' };
  },
});
