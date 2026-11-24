import { isServiceOpenAt, serviceDuration, toMinutes } from '@/features/menus/services/times';
import type { MealService } from '@/features/menus/types/menu';

/**
 * Indicateur « ouvert maintenant » : calcul PUR à partir des horaires de service et du fuseau du restaurant (module sans
 * dépendance serveur : il tourne dans le navigateur, dans un petit îlot client, pour que la page reste statique et mise en cache).
 *
 * Règles :
 *  - le restaurant est ouvert si l'UN de ses services actifs, avec des horaires, est en cours à l'heure LOCALE du restaurant ;
 *  - un service qui passe minuit (22:00 à 02:00) est en cours jusqu'à son heure de fin, le lendemain compris ;
 *  - sinon le restaurant est fermé, et le prochain service (aujourd'hui, ou demain) est indiqué ;
 *  - un restaurant sans service horodaté n'a PAS d'état (on n'affiche rien plutôt qu'un « fermé » inexact).
 */

export type TimedService = { kind: MealService; startTime: string | null; endTime: string | null };

export type OpenState =
  | { status: 'open'; kind: MealService; closesAt: string }
  | { status: 'closed'; next: { kind: MealService; opensAt: string } | null }
  | null;

/** Heure locale « HH:MM » d'un instant dans un fuseau IANA ; nulle si le fuseau est inconnu de la plateforme. */
export function localTimeIn(timezone: string, instant: Date): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
    const hour = parts.find((part) => part.type === 'hour')?.value;
    const minute = parts.find((part) => part.type === 'minute')?.value;
    if (!hour || !minute) return null;
    // Certains moteurs rendent « 24 » pour minuit malgré h23 : ramené à « 00 ».
    return `${hour === '24' ? '00' : hour}:${minute}`;
  } catch {
    // RangeError : fuseau horaire inconnu.
    return null;
  }
}

function hasHours(service: TimedService): service is TimedService & { startTime: string; endTime: string } {
  return service.startTime !== null && service.endTime !== null && serviceDuration(service.startTime, service.endTime) !== null;
}

/** État du restaurant à l'heure locale « HH:MM » donnée (nul sans service horodaté). */
export function openStateAt(services: readonly TimedService[], time: string): OpenState {
  const timed = services.filter(hasHours);
  if (timed.length === 0) return null;

  const current = timed.find((service) => isServiceOpenAt(service.startTime, service.endTime, time));
  if (current) return { status: 'open', kind: current.kind, closesAt: current.endTime };

  // Prochain début : le plus proche APRÈS maintenant (distance en minutes, en passant par demain si besoin).
  const now = toMinutes(time);
  let best: { kind: MealService; opensAt: string; distance: number } | null = null;
  for (const service of timed) {
    const start = toMinutes(service.startTime);
    const distance = (start - now + 24 * 60) % (24 * 60);
    if (best === null || distance < best.distance) best = { kind: service.kind, opensAt: service.startTime, distance };
  }
  return { status: 'closed', next: best ? { kind: best.kind, opensAt: best.opensAt } : null };
}

/** État du restaurant à un instant donné, dans le fuseau du restaurant (nul si le fuseau est inconnu ou sans service horodaté). */
export function openStateNow(services: readonly TimedService[], timezone: string, instant: Date): OpenState {
  const time = localTimeIn(timezone, instant);
  return time === null ? null : openStateAt(services, time);
}
