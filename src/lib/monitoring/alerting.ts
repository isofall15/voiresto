import type { LogEntry } from '@/lib/security/logger';
import { ALERT_WINDOW_SECONDS, type AlertStore } from './alert-store';
import { buildAlertMessage, type AlertMessage } from './alert-message';
import { classify } from './rules';

/**
 * Orchestration des alertes (phase 31) : reçoit chaque événement du journal (déjà expurgé), décide s'il faut alerter (rules.ts), vérifie
 * les anti-doublons et le plafond (alert-store.ts), construit un message sans donnée personnelle (alert-message.ts) et l'envoie.
 *
 * Garanties : l'envoi est en arrière-plan et ne retarde jamais une requête ; toute panne de l'alerte est avalée (jamais d'exception
 * vers le code appelant, jamais de boucle : les événements « alert… » ne déclenchent pas d'alerte) ; un envoi a un délai maximal.
 */

export const SEND_TIMEOUT_MS = 8000;

export type AlerterDependencies = {
  /** Envoie le message aux destinataires. */
  send: (message: AlertMessage) => Promise<void>;
  store: AlertStore;
  /** Exécute une tâche sans bloquer la requête (waitUntil de la plateforme si elle existe). */
  schedule: (task: Promise<unknown>) => void;
  /** Rapporte un échec de l'alerte elle-même (niveau « warn » : jamais une nouvelle alerte). */
  report: (event: string, fields: Record<string, unknown>) => void;
  brand: string;
  now?: () => number;
};

function withTimeout<T>(task: Promise<T>, milliseconds: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Délai dépassé')), milliseconds);
    task.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('Échec'));
      },
    );
  });
}

export function createAlerter(deps: AlerterDependencies) {
  const now = deps.now ?? Date.now;
  /** Événements « en pic » déjà signalés par cette instance : on ne les recompte plus avant la fin de la fenêtre. */
  const quietUntil = new Map<string, number>();

  async function deliver(
    entry: LogEntry,
    event: string,
    scope: 'immediate' | 'spike',
    spike?: { count: number; windowSeconds: number },
  ): Promise<void> {
    try {
      if (!(await deps.store.claim(`${scope}:${event}`, ALERT_WINDOW_SECONDS))) return;
      if (!(await deps.store.budget())) {
        deps.report('alert_budget_exceeded', { event });
        return;
      }
      const message = buildAlertMessage(entry, { brand: deps.brand, ...(spike ? { spike } : {}) });
      await withTimeout(deps.send(message), SEND_TIMEOUT_MS);
    } catch (error) {
      deps.report('alert_delivery_failed', {
        event,
        cause: error instanceof Error ? error.name : 'inconnue',
      });
    }
  }

  async function countSpike(
    entry: LogEntry,
    event: string,
    threshold: number,
    windowSeconds: number,
  ): Promise<void> {
    try {
      const total = await deps.store.count(event, windowSeconds);
      if (total < threshold) return;
      // Seuil atteint : cette instance ne recompte plus cet événement avant la fin de la fenêtre (économie de commandes Redis).
      quietUntil.set(event, now() + windowSeconds * 1000);
      await deliver(entry, event, 'spike', { count: total, windowSeconds });
    } catch (error) {
      deps.report('alert_delivery_failed', {
        event,
        cause: error instanceof Error ? error.name : 'inconnue',
      });
    }
  }

  return {
    /** À brancher sur le journal : ne lève jamais et ne bloque jamais. */
    handle(entry: LogEntry): void {
      try {
        const decision = classify(entry);
        if (decision.kind === 'ignore') return;

        if (decision.kind === 'immediate') {
          deps.schedule(deliver(entry, decision.event, 'immediate'));
          return;
        }

        const quiet = quietUntil.get(decision.event);
        if (quiet !== undefined && quiet > now()) return;
        deps.schedule(countSpike(entry, decision.event, decision.threshold, decision.windowSeconds));
      } catch {
        // Une alerte défaillante ne doit jamais perturber le code qui journalise.
      }
    },
  };
}
