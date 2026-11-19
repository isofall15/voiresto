/** Langues de la plateforme (cahier des charges, partie 8). */
export const locales = ['fr', 'en', 'es', 'pt', 'ar'] as const;

export type Locale = (typeof locales)[number];

/** Langue par défaut. */
export const defaultLocale: Locale = 'fr';

/**
 * Langues dont les messages existent à ce stade.
 * Les autres langues arrivent avec l'internationalisation complète.
 */
export const availableLocales = ['fr'] as const satisfies readonly Locale[];

/** Indique si une valeur reçue (non fiable) est une langue prise en charge. */
export function isSupportedLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

/** Sens d'écriture d'une langue : l'arabe s'écrit de droite à gauche. */
export function getDirection(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}
