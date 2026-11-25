import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Secret partagé de la tâche planifiée pour les tests de parcours : valeur d'essai (jamais un vrai secret), posée dans l'environnement
 * du serveur de test par playwright.config.ts (variable CRON_SECRET) et utilisée par les tests pour appeler la VRAIE route
 * `/api/cron/expire-subscriptions`, comme le fait Vercel Cron (`Authorization: Bearer <secret>`). Fichier sans dépendance du projet :
 * le fichier de configuration de Playwright (chargé en CommonJS) l'importe.
 */
export const E2E_CRON_SECRET = 'essai-secret-tache-parcours-0123456789abcdef';
export const CRON_PATH = '/api/cron/expire-subscriptions';

/**
 * Port SMTP du courrier de test local (Mailpit), lu dans la section [local_smtp] de supabase/config.toml : l'application y envoie ses
 * e-mails de notification pendant les parcours. Échoue avec un message clair si la ligne `smtp_port` est absente ou commentée.
 */
export function localSmtpPort(root: string = process.cwd()): number {
  const config = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
  const start = config.indexOf('\n[local_smtp]');
  if (start === -1) throw new Error('Section [local_smtp] absente de supabase/config.toml.');
  const rest = config.slice(start + 1);
  const next = rest.slice(1).search(/^\[/m);
  const body = next === -1 ? rest : rest.slice(0, next + 1);
  const match = /^smtp_port\s*=\s*(\d+)/m.exec(body);
  if (!match) throw new Error('Clé « smtp_port » absente (ou commentée) de la section [local_smtp].');
  return Number(match[1]);
}
