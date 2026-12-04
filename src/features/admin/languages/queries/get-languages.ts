import 'server-only';
import { defaultLocale, locales, type Locale } from '@/i18n/config';
import type { DbClient } from '@/lib/security/identity';
import ar from '@/messages/ar.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import pt from '@/messages/pt.json';
import { DISABLED_LOCALES_KEY, disabledLocalesSchema } from '../schemas/languages';
import { completeness, type Completeness } from '../services/completeness';

// Les textes sont ceux de la version déployée : ils ne se modifient que dans les fichiers versionnés.
const MESSAGES: Record<Locale, unknown> = { fr, en, es, pt, ar };

export type AdminLanguage = Completeness & { locale: Locale; enabled: boolean };

/** Langues désactivées, lues avec le client de l'administrateur (sans cache) ; aucune si le paramètre n'existe pas. */
export async function getDisabledLocales(supabase: DbClient): Promise<Locale[]> {
  const { data, error } = await supabase
    .from('platform_settings')
    .select('value')
    .eq('key', DISABLED_LOCALES_KEY)
    .maybeSingle();
  if (error) throw new Error(`Langues désactivées illisibles (code ${error.code})`);
  const parsed = disabledLocalesSchema.safeParse(data?.value ?? []);
  return parsed.success ? parsed.data.filter((locale) => locale !== defaultLocale) : [];
}

export async function listLanguages(supabase: DbClient): Promise<AdminLanguage[]> {
  const disabled = await getDisabledLocales(supabase);
  return locales.map((locale) => ({
    locale,
    enabled: !disabled.includes(locale),
    ...completeness(MESSAGES[defaultLocale], MESSAGES[locale]),
  }));
}
