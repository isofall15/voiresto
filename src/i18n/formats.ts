import { getDirection, type Locale } from './config';

/**
 * Formats écrits selon la langue (dates, heures, nombres, montants), tous produits par `Intl`.
 * Module PUR : aucune dépendance au navigateur ni au serveur.
 */

/** Étiquette `Intl` d'une langue : les chiffres restent latins en arabe (docs/architecture.md, question 26). */
export function intlLocale(locale: string): string {
  return locale === 'ar' ? 'ar-u-nu-latn' : locale;
}

/** Date en toutes lettres (« 4 décembre 2026 »), en UTC : une date de la plateforme, pas d'un fuseau. */
export function formatLongDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}

/** Langues qui comptent les heures sur douze (« 3:00 PM ») ; les autres écrivent « 15:00 ». */
const TWELVE_HOUR_LOCALES = new Set(['en', 'ar']);

/**
 * Heure d'un service (« HH:MM », heure locale du restaurant) écrite selon l'usage de la langue :
 * « 02:00 » en français, « 2:00 AM » en anglais. Une valeur inattendue est rendue telle quelle.
 */
export function formatServiceTime(value: string, locale: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(2000, 0, 1, Number(match[1]), Number(match[2])));
  return new Intl.DateTimeFormat(intlLocale(locale), {
    hour: TWELVE_HOUR_LOCALES.has(locale) ? 'numeric' : '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(date);
}

/** « First strong isolate » et « pop directional isolate » : le fragment garde son propre sens de lecture. */
const isolate = (text: string) => `⁨${text}⁩`;

/**
 * Début et fin d'une plage horaire. En arabe, chaque heure est isolée de la phrase qui l'entoure, pour
 * que la plage se lise dans le bon ordre.
 */
export function formatHourRange(start: string, end: string, locale: Locale) {
  const rightToLeft = getDirection(locale) === 'rtl';
  const write = (value: string) => {
    const text = formatServiceTime(value, locale);
    return rightToLeft ? isolate(text) : text;
  };
  return { start: write(start), end: write(end) };
}
