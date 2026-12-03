import { first, isoDay, lenient, type SearchParams } from '../../schemas/list-params';

/** Période la plus longue acceptée par la base, en jours. */
export const MAX_PERIOD_DAYS = 1100;

const DAY_MS = 24 * 60 * 60 * 1000;

export type Period = { from: string; to: string };

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Les douze derniers mois, mois courant compris. */
export function defaultPeriod(now: Date): Period {
  const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1);
  return { from: iso(from), to: iso(now.getTime()) };
}

/** Période de l'adresse ; une borne absente, invalide, inversée ou trop longue donne la période par défaut. */
export function parsePeriod(params: SearchParams, now: Date = new Date()): Period {
  const fallback = defaultPeriod(now);
  const from = lenient(isoDay, first(params, 'from')) ?? fallback.from;
  const to = lenient(isoDay, first(params, 'to')) ?? fallback.to;
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS;
  return days >= 0 && days <= MAX_PERIOD_DAYS ? { from, to } : fallback;
}
