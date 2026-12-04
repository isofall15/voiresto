/** Langues de la plateforme (cahier des charges, partie 8). */
export const locales = ['fr', 'en', 'es', 'pt', 'ar'] as const;

export type Locale = (typeof locales)[number];

/** Langue par défaut. */
export const defaultLocale: Locale = 'fr';

/**
 * Langues servies par le site. Les cinq langues sont routées ; tant que la traduction complète
 * n'est pas faite (es, pt et ar), les textes absents se replient sur le français
 * (voir loadMessages dans messages.ts).
 */
export const availableLocales = locales;

/** Nom de chaque langue, écrit dans sa propre langue (jamais traduit). */
export const localeLabels: Record<Locale, string> = {
  fr: 'Français',
  en: 'English',
  es: 'Español',
  pt: 'Português',
  ar: 'العربية',
};

/** Cookie qui mémorise le choix de langue du visiteur (préférence fonctionnelle, sans donnée personnelle). */
export const localeCookieName = 'NEXT_LOCALE';

/** Durée de conservation du choix de langue : un an. */
export const localeCookieMaxAge = 60 * 60 * 24 * 365;

/** Indique si une valeur reçue (non fiable) est une langue prise en charge : liste blanche stricte. */
export function isSupportedLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

/** Sens d'écriture d'une langue : l'arabe s'écrit de droite à gauche. */
export function getDirection(locale: Locale): 'ltr' | 'rtl' {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

/**
 * Attributs « lang » et « dir » d'un texte rédigé par un restaurateur (description, plats), selon la langue
 * principale de sa fiche : un texte français reste lu de gauche à droite sur une page arabe. Langue inconnue :
 * le navigateur déduit le sens du texte.
 */
export function contentLanguage(locale: Locale | undefined): { lang?: Locale; dir: 'ltr' | 'rtl' | 'auto' } {
  return locale ? { lang: locale, dir: getDirection(locale) } : { dir: 'auto' };
}
