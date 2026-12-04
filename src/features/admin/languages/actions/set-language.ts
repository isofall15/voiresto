'use server';

import { revalidateTag } from 'next/cache';
import { PUBLIC_SETTINGS_TAG } from '@/lib/platform/public-settings';
import { RATE_LIMIT_RULES } from '@/lib/security/rate-limit';
import { safeAction } from '@/lib/security/safe-action';
import type { AdminResult } from '../../schemas/outcomes';
import { readWriteError } from '../../services/admin-rpc';
import { getDisabledLocales } from '../queries/get-languages';
import { DISABLED_LOCALES_KEY, OPTIONAL_LOCALES, setLanguageSchema } from '../schemas/languages';

/**
 * Active ou désactive une langue du site (« settings:manage »). Le français ne se désactive jamais. La base contrôle la
 * valeur et journalise l'écriture ; le site public prend le changement en compte immédiatement.
 */
export const setLanguageAction = safeAction({
  name: 'admin.language',
  access: { kind: 'permission', permission: 'settings:manage' },
  rateLimit: RATE_LIMIT_RULES.admin,
  schema: setLanguageSchema,
  audit: { action: 'admin.language_change', resourceType: 'platform_setting' },
  handler: async ({ input, auth }): Promise<AdminResult> => {
    const current = new Set(await getDisabledLocales(auth.supabase));
    if (input.enabled) current.delete(input.locale);
    else current.add(input.locale);
    const value = OPTIONAL_LOCALES.filter((locale) => current.has(locale));

    const updated = await auth.supabase
      .from('platform_settings')
      .update({ value })
      .eq('key', DISABLED_LOCALES_KEY)
      .select('key');
    if (updated.error) readWriteError(updated.error, 'Modification des langues');
    if (updated.data.length === 0) {
      const inserted = await auth.supabase
        .from('platform_settings')
        .insert({ key: DISABLED_LOCALES_KEY, value, is_sensitive: false });
      if (inserted.error) readWriteError(inserted.error, 'Modification des langues');
    }
    revalidateTag(PUBLIC_SETTINGS_TAG, { expire: 0 });
    return { outcome: 'done' };
  },
});
