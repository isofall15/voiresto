/**
 * Règles des formulaires de publicité, sans dépendance : le même module sert au navigateur (messages immédiats) et au
 * serveur (qui revérifie tout avec son schéma).
 */
export const AD_STATUSES = ['draft', 'active', 'paused', 'ended'] as const;
export type AdStatus = (typeof AD_STATUSES)[number];

export const AD_TEXT_MAX = 120;

/** Ni balise ni caractère de contrôle (la base le vérifie aussi). */
export function validAdText(value: string): boolean {
  const text = value.trim();
  return text.length >= 1 && text.length <= AD_TEXT_MAX && !/[<>\p{Cc}]/u.test(text);
}

/** Jour « AAAA-MM-JJ » ; la période va du début du premier jour à la fin du dernier, en temps universel. */
export function periodBounds(startsOn: string, endsOn: string): { startsAt: string; endsAt: string } {
  const next = new Date(Date.parse(`${endsOn}T00:00:00.000Z`) + 24 * 60 * 60 * 1000);
  return { startsAt: `${startsOn}T00:00:00.000Z`, endsAt: next.toISOString() };
}

/** Les deux jours d'une période enregistrée (le dernier est celui qui précède l'instant de fin). */
export function periodDays(startsAt: string, endsAt: string): { startsOn: string; endsOn: string } {
  return {
    startsOn: new Date(startsAt).toISOString().slice(0, 10),
    endsOn: new Date(Date.parse(endsAt) - 1).toISOString().slice(0, 10),
  };
}

/** Ce que l'administrateur voit : une publicité active peut être à venir ou terminée. */
export type AdDisplayStatus = AdStatus | 'scheduled' | 'expired';

export function displayStatus(status: AdStatus, startsAt: string, endsAt: string, now: number): AdDisplayStatus {
  if (status !== 'active') return status;
  if (Date.parse(endsAt) <= now) return 'expired';
  return Date.parse(startsAt) > now ? 'scheduled' : 'active';
}
