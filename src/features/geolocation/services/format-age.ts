import type { Locale } from '@/i18n/config';
import { intlLocale } from '@/i18n/formats';

/**
 * Âge d'une position mémorisée, dit simplement et selon la langue : « à l'instant », « il y a 5 minutes », « il y a 3 heures ».
 * Chiffres toujours LATINS (0 à 9), y compris en arabe (docs/architecture.md, question 26). Module PUR : l'instant est un paramètre.
 */
export function formatAge(savedAt: number, now: number, locale: Locale): string {
  const formatter = new Intl.RelativeTimeFormat(intlLocale(locale), { numeric: 'auto' });
  const minutes = Math.max(0, Math.round((now - savedAt) / 60_000));
  if (minutes < 60) return formatter.format(-minutes, 'minute');
  return formatter.format(-Math.round(minutes / 60), 'hour');
}
