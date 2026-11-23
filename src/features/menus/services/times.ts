/**
 * Horaires d'un service de repas : heures locales du restaurant, sans date, au format « HH:MM ». Module PUR (serveur et navigateur).
 *
 * Règle documentée (docs/database.md, section 0.4) : une heure de fin ANTÉRIEURE à l'heure de début signifie que le service se
 * termine LE LENDEMAIN (22:00 à 02:00). Début et fin ne sont jamais égaux (la base le refuse aussi). L'interface l'explique par un
 * pictogramme (lever de soleil) et un libellé court (« jusqu'au lendemain »).
 */

export const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutes proposées par le sélecteur (le serveur accepte n'importe quelle minute valable). */
export const MINUTE_STEPS = ['00', '15', '30', '45'] as const;

export const HOURS: readonly string[] = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));

/** Heure de la base (« 11:00:00 ») ramenée à « 11:00 » ; nulle reste nulle. */
export function normalizeDbTime(value: string | null): string | null {
  if (value === null) return null;
  const match = /^(\d{2}):(\d{2})/.exec(value);
  return match ? `${match[1]}:${match[2]}` : null;
}

/** Nombre de minutes depuis minuit ; `NaN` si l'heure est mal formée. */
export function toMinutes(time: string): number {
  const match = TIME_PATTERN.exec(time);
  if (!match) return Number.NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Le service se termine-t-il le lendemain ? Vrai si la fin précède strictement le début. */
export function endsNextDay(start: string | null, end: string | null): boolean {
  if (start === null || end === null) return false;
  const from = toMinutes(start);
  const to = toMinutes(end);
  return Number.isFinite(from) && Number.isFinite(to) && to < from;
}

/** Durée du service en minutes (au lendemain comprise) ; nulle si les horaires sont absents, mal formés ou identiques. */
export function serviceDuration(start: string | null, end: string | null): number | null {
  if (start === null || end === null) return null;
  const from = toMinutes(start);
  const to = toMinutes(end);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return null;
  return to > from ? to - from : 24 * 60 - from + to;
}

/** Le service est-il ouvert à cette heure (« HH:MM ») ? Gère le service qui passe minuit. */
export function isServiceOpenAt(start: string | null, end: string | null, time: string): boolean {
  if (start === null || end === null) return false;
  const now = toMinutes(time);
  const from = toMinutes(start);
  const to = toMinutes(end);
  if (![now, from, to].every(Number.isFinite) || from === to) return false;
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/** Découpe « HH:MM » en heure et minute pour les sélecteurs ; vide si l'heure est absente ou mal formée. */
export function splitTime(time: string | null): { hour: string; minute: string } {
  const match = time === null ? null : TIME_PATTERN.exec(time);
  return match ? { hour: match[1] ?? '', minute: match[2] ?? '' } : { hour: '', minute: '' };
}

/** Assemble heure et minute en « HH:MM » ; nul tant que l'un des deux manque. */
export function joinTime(hour: string, minute: string): string | null {
  if (hour === '' || minute === '') return null;
  const time = `${hour}:${minute}`;
  return TIME_PATTERN.test(time) ? time : null;
}
