/** État montré d'une mise en avant : celui de la base, précisé par les dates (une échéance passée est « terminée »). */
export type SponsorshipStatus = 'pending' | 'active' | 'ended' | 'canceled';
export type SponsorshipState = 'pending' | 'scheduled' | 'running' | 'ended' | 'canceled';

export function sponsorshipState(
  status: SponsorshipStatus,
  startsAt: string,
  endsAt: string,
  now: number,
): SponsorshipState {
  if (status === 'canceled' || status === 'ended') return status;
  if (Date.parse(endsAt) <= now) return 'ended';
  if (status === 'pending') return 'pending';
  return Date.parse(startsAt) > now ? 'scheduled' : 'running';
}

/** Seule une mise en avant en attente, à venir ou en cours peut être arrêtée. */
export function canBeEnded(state: SponsorshipState): boolean {
  return state === 'pending' || state === 'scheduled' || state === 'running';
}
