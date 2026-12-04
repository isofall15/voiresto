import { z } from 'zod';
import { defaultLocale, locales, type Locale } from '@/i18n/config';

/** Paramètre ordinaire (non sensible) qui liste les langues désactivées : la base impose la même liste. */
export const DISABLED_LOCALES_KEY = 'languages.disabled';

/** Langues qu'on peut désactiver : toutes sauf le français, langue par défaut et de repli. */
export const OPTIONAL_LOCALES = locales.filter(
  (locale): locale is Exclude<Locale, typeof defaultLocale> => locale !== defaultLocale,
);

export const disabledLocalesSchema = z.array(z.enum(locales));

export const setLanguageSchema = z.strictObject({
  locale: z.enum(locales).exclude([defaultLocale]),
  enabled: z.boolean(),
});
