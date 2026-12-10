import type { LogEntry } from '@/lib/security/logger';

/**
 * Règles d'alerte (phase 31, docs/runbooks/supervision.md). Module pur : il décide, il n'envoie rien.
 *
 * Deux sortes d'alertes :
 *  - IMMÉDIATE : tout événement de niveau « error » du journal. Par convention du dépôt, « error » ne sert qu'aux pannes réelles
 *    (erreur serveur non gérée, échec d'un paiement ou d'un webhook, échec de la tâche d'expiration, limiteur indisponible,
 *    écriture d'audit manquée...) ;
 *  - EN PIC : des événements de niveau « warn » qui ne sont inquiétants qu'en nombre (signatures de paiement invalides, appels
 *    refusés à la tâche planifiée, refus de limitation de débit). L'alerte part quand le seuil est atteint dans la fenêtre.
 */

export type AlertDecision =
  | { kind: 'ignore' }
  | { kind: 'immediate'; event: string }
  | { kind: 'spike'; event: string; threshold: number; windowSeconds: number };

/** Événements de niveau « warn » surveillés en nombre : seuil et fenêtre (par instance du serveur). */
export const SPIKE_RULES: Readonly<Record<string, { threshold: number; windowSeconds: number }>> = {
  // Notifications de paiement dont la signature est invalide ou le corps illisible : tentative de fraude possible.
  payment_webhook_rejected: { threshold: 5, windowSeconds: 600 },
  payment_webhook_malformed: { threshold: 5, windowSeconds: 600 },
  // Appels à la tâche planifiée avec un mauvais secret.
  cron_rejected: { threshold: 3, windowSeconds: 600 },
  // Requêtes refusées par la limitation de débit (attaque par force brute ou par volume).
  rate_limited: { threshold: 100, windowSeconds: 600 },
  // Appels à l'API depuis une origine non autorisée.
  api_origin_rejected: { threshold: 30, windowSeconds: 600 },
};

/** Nom d'événement sûr : il entre dans l'objet du message, donc ni espace, ni saut de ligne, ni caractère étrange. */
const SAFE_EVENT = /^[a-z][a-z0-9_.:-]{0,63}$/;

export function isSafeEventName(event: unknown): event is string {
  return typeof event === 'string' && SAFE_EVENT.test(event);
}

export function classify(entry: Pick<LogEntry, 'level' | 'event'>): AlertDecision {
  const { event } = entry;
  // Les événements du système d'alerte lui-même ne déclenchent jamais d'alerte (pas de boucle).
  if (!isSafeEventName(event) || event.startsWith('alert')) return { kind: 'ignore' };

  if (entry.level === 'error') return { kind: 'immediate', event };

  const spike = entry.level === 'warn' ? SPIKE_RULES[event] : undefined;
  return spike ? { kind: 'spike', event, ...spike } : { kind: 'ignore' };
}

/** Domaine d'un événement, pour l'objet du message et pour savoir où regarder. */
export function categoryOf(event: string): string {
  if (event.startsWith('payment_') || event.startsWith('admin.refund')) return 'paiement';
  if (
    event.startsWith('cron_') ||
    event.startsWith('subscription_expiration') ||
    event.startsWith('expiry_reminders') ||
    event.startsWith('notification_email')
  ) {
    return 'tâche planifiée';
  }
  if (event.startsWith('rate_limit')) return 'limitation de débit';
  if (event === 'server_error' || event === 'request_failed') return 'erreur du serveur';
  if (event.startsWith('audit_')) return "journal d'audit";
  if (event.startsWith('api_origin')) return 'origine refusée';
  if (event.startsWith('health_')) return 'disponibilité';
  return 'erreur';
}
