import { z } from 'zod';

/**
 * Paramètres de la plateforme réservés au superadministrateur (« settings:manage_sensitive »). La base impose les mêmes
 * types, bornes et sensibilité (déclencheur « platform_settings_b_validate ») ; en l'absence d'une ligne, la valeur par
 * défaut ci-dessous s'applique, la même que dans la base.
 */
export const SETTING_DEFAULTS = {
  'sponsored.radius_km': 5,
  'photos.max_per_restaurant': 8,
  'reminders.days_before': [7, 3, 1],
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
export const SETTING_KEYS = Object.keys(SETTING_DEFAULTS) as SettingKey[];

export const SPONSORED_RADIUS = { min: 1, max: 100 } as const;
export const MAX_PHOTOS = { min: 1, max: 8 } as const;
export const REMINDER_DAY = { min: 1, max: 30, count: 3 } as const;

const radius = z.number().int().min(SPONSORED_RADIUS.min).max(SPONSORED_RADIUS.max);
const photos = z.number().int().min(MAX_PHOTOS.min).max(MAX_PHOTOS.max);
const reminders = z
  .array(z.number().int().min(REMINDER_DAY.min).max(REMINDER_DAY.max))
  .min(1)
  .max(REMINDER_DAY.count)
  .refine((days) => new Set(days).size === days.length, 'duplicate');

export const saveSettingSchema = z.discriminatedUnion('key', [
  z.strictObject({ key: z.literal('sponsored.radius_km'), value: radius }),
  z.strictObject({ key: z.literal('photos.max_per_restaurant'), value: photos }),
  z.strictObject({ key: z.literal('reminders.days_before'), value: reminders }),
]);

export type SaveSettingInput = z.input<typeof saveSettingSchema>;

export type PlatformSettings = {
  radiusKm: number;
  maxPhotos: number;
  reminderDays: number[];
};
