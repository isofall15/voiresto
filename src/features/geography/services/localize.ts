import { locales, type Locale } from '@/i18n/config';

/** Nom d'une unité ou d'un pays dans la langue demandée, à défaut le nom officiel. Une valeur inattendue est ignorée. */
export function localizedName(
  official: string,
  translations: Readonly<Record<string, unknown>> | null | undefined,
  locale: Locale,
): string {
  const translated = translations?.[locale];
  return typeof translated === 'string' && translated.trim() !== '' ? translated : official;
}

/**
 * Libellé d'un niveau : dans la langue de la page ; à défaut dans la langue officielle du pays (le nom LOCAL du niveau) ; à
 * défaut dans la première langue renseignée. Chaîne vide s'il n'y en a aucune (l'interface emploie alors son libellé générique).
 */
export function localizedLevelLabel(
  labels: Readonly<Record<string, unknown>> | null | undefined,
  locale: Locale,
  countryDefaultLocale: Locale,
): string {
  if (!labels) return '';
  const order: string[] = [locale, countryDefaultLocale, ...locales];
  for (const language of order) {
    const value = labels[language];
    if (typeof value === 'string' && value.trim() !== '') return value;
  }
  return '';
}

/** Tri par ordre alphabétique de la langue de la page (accents et casse compris), stable. */
export function sortByName<T extends { name: string }>(items: readonly T[], locale: Locale): T[] {
  const collator = new Intl.Collator(locale);
  return [...items].sort((a, b) => collator.compare(a.name, b.name));
}
