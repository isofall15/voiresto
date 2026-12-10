import 'server-only';
import { Redis } from '@upstash/redis';
import { serverEnv } from '@/lib/env/server';
import { addLogListener, logger } from '@/lib/security/logger';
import { alertMailerFromEnv } from './alert-mailer';
import { createAlertStore } from './alert-store';
import { createAlerter } from './alerting';
import { runInBackground } from './background';

/**
 * Branche les alertes sur le journal (phase 31). Appelée une fois au démarrage du serveur (src/instrumentation.ts, `register`).
 * Sans ALERT_EMAIL_TO (ou sans SMTP), rien n'est branché : les erreurs restent dans les journaux, comme avant.
 * Retourne vrai si les alertes sont actives.
 */
let installed = false;

export function installAlerting(options: { brand: string }): boolean {
  if (installed) return true;
  const send = alertMailerFromEnv(options.brand);
  if (send === null) {
    logger.info('alerting_not_configured');
    return false;
  }

  const redis = new Redis({
    url: serverEnv.UPSTASH_REDIS_REST_URL,
    token: serverEnv.UPSTASH_REDIS_REST_TOKEN,
    // Aucun nouvel essai : une alerte ne doit jamais retarder la requête qui l'a provoquée.
    retry: false,
  });
  const alerter = createAlerter({
    send,
    store: createAlertStore({ redis }),
    schedule: runInBackground,
    report: (event, fields) => logger.warn(event, fields),
    brand: options.brand,
  });
  addLogListener((entry) => alerter.handle(entry));
  installed = true;
  logger.info('alerting_enabled');
  return true;
}
