import 'server-only';
import { unstable_cache } from 'next/cache';
import { z } from 'zod';
import { defaultLocale, locales, type Locale } from '@/i18n/config';
import { logger } from '@/lib/security/logger';

/**
 * Les deux seuls réglages de la plateforme que le site public connaît (fonction « platform_public_settings ») : les langues
 * désactivées et le nombre de photos au plus par restaurant. Lecture sans cookie, mise en cache SANS durée, sous une
 * étiquette que l'administration invalide après un changement : une durée ferait régénérer toutes les pages du site, alors
 * que l'accueil et la recherche restent entièrement statiques (rendering-strategy.md, section 2.1). En cas d'échec (base
 * injoignable, construction sans base), les valeurs par défaut s'appliquent : le site reste servi dans toutes les langues.
 */
export const PUBLIC_SETTINGS_TAG = 'platform-settings';
const READ_TIMEOUT_MS = 5000;

export type PublicSettings = { disabledLocales: string[]; maxPhotos: number };

export const DEFAULT_PUBLIC_SETTINGS: PublicSettings = { disabledLocales: [], maxPhotos: 8 };

const schema = z.object({
  disabled_locales: z.array(z.string()),
  max_photos: z.number().int().min(1).max(8),
});

async function load(): Promise<PublicSettings> {
  // Chargé à la lecture seulement : importer ce module n'exige pas que l'environnement de Supabase soit défini.
  const { createPublicClient } = await import('@/lib/supabase/public');
  const { data, error } = await createPublicClient()
    .rpc('platform_public_settings')
    .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
  if (error) throw new Error(`Réglages publics illisibles (code ${error.code})`);
  const settings = schema.parse(data);
  return { disabledLocales: settings.disabled_locales, maxPhotos: settings.max_photos };
}

export async function getPublicSettings(): Promise<PublicSettings> {
  try {
    // Enveloppe créée à l'appel : hors de Next.js (tests), l'échec est rattrapé comme une base injoignable.
    return await unstable_cache(load, ['platform-public-settings'], {
      revalidate: false,
      tags: [PUBLIC_SETTINGS_TAG],
    })();
  } catch (error) {
    logger.warn('public_settings_unavailable', { reason: error instanceof Error ? error.name : 'unknown' });
    return DEFAULT_PUBLIC_SETTINGS;
  }
}

/** Langues proposées au public : le français toujours, les autres tant qu'elles ne sont pas désactivées. */
export async function getEnabledLocales(): Promise<Locale[]> {
  const { disabledLocales } = await getPublicSettings();
  return locales.filter((locale) => locale === defaultLocale || !disabledLocales.includes(locale));
}
