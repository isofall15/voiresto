import 'server-only';
import type { DbClient } from '@/lib/security/identity';
import {
  SETTING_DEFAULTS,
  SETTING_KEYS,
  saveSettingSchema,
  type PlatformSettings,
  type SettingKey,
} from '../schemas/platform-settings';

/**
 * Paramètres et leur historique, avec le client de l'administrateur (la RLS exige « settings:manage_sensitive » pour un
 * paramètre sensible, « audit:read » pour le journal). Une valeur illisible est remplacée par la valeur par défaut.
 */
export async function getPlatformSettings(supabase: DbClient): Promise<PlatformSettings> {
  const { data, error } = await supabase.from('platform_settings').select('key, value').in('key', SETTING_KEYS);
  if (error) throw new Error(`Paramètres illisibles (code ${error.code})`);
  const stored = new Map(data.map((row) => [row.key, row.value]));

  function value<K extends SettingKey>(key: K): number | number[] {
    const parsed = saveSettingSchema.safeParse({ key, value: stored.get(key) });
    const fallback: number | readonly number[] = SETTING_DEFAULTS[key];
    return parsed.success ? parsed.data.value : typeof fallback === 'number' ? fallback : [...fallback];
  }

  return {
    radiusKm: value('sponsored.radius_km') as number,
    maxPhotos: value('photos.max_per_restaurant') as number,
    reminderDays: value('reminders.days_before') as number[],
  };
}

export type SettingChange = {
  id: string;
  occurredAt: string;
  key: string;
  before: string | null;
  after: string | null;
};

export const SETTING_HISTORY_LIMIT = 20;

/** Une valeur du journal, rendue en texte court. */
function readable(state: unknown): { key: string; value: string } | null {
  if (!state || typeof state !== 'object') return null;
  const { key, value } = state as { key?: unknown; value?: unknown };
  if (typeof key !== 'string') return null;
  // Une liste vide (aucune langue désactivée) se lit « — ».
  return { key, value: Array.isArray(value) ? value.join(', ') || '—' : JSON.stringify(value) };
}

export async function listSettingHistory(supabase: DbClient): Promise<SettingChange[]> {
  const { data, error } = await supabase
    .from('audit_logs')
    .select('id, occurred_at, before_state, after_state')
    .eq('resource_type', 'platform_setting')
    // Les refus enregistrés par l'action n'ont pas d'état : ils ne sont pas des changements.
    .eq('outcome', 'success')
    .not('after_state', 'is', null)
    .order('occurred_at', { ascending: false })
    .limit(SETTING_HISTORY_LIMIT);
  if (error) throw new Error(`Historique des paramètres illisible (code ${error.code})`);

  return data.flatMap((row) => {
    const after = readable(row.after_state);
    if (!after) return [];
    return [
      {
        id: row.id,
        occurredAt: row.occurred_at,
        key: after.key,
        before: readable(row.before_state)?.value ?? null,
        after: after.value,
      },
    ];
  });
}
