import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { E2E_CRON_SECRET } from './cron-secret';
import { TEST_PASSWORD } from './fixtures';
import { secretValues } from './local-stack';
import { MOCK_WEBHOOK_SECRET } from './payment-secret';
import { findPersonalData } from './personal-data';

/**
 * Fin de TOUTE exécution des parcours (prompt 28) : le journal entier du serveur (scripts/e2e-server.mjs) est relu.
 * Une donnée personnelle ou un secret fait échouer l'exécution, quel que soit le parcours qui l'a provoqué.
 * Le message ne cite que la nature de la donnée et la ligne, jamais la valeur.
 */
export default function checkServerLog(): void {
  const path = join(process.cwd(), 'node_modules', '.cache', 'e2e-server.log');
  if (!existsSync(path)) {
    if (process.env.CI) throw new Error('Journal du serveur de test absent : contrôle impossible.');
    console.warn('[E2E] journal du serveur absent (serveur déjà lancé autrement) : non contrôlé.');
    return;
  }
  const log = readFileSync(path, 'utf8');
  const findings = findPersonalData(log, [
    TEST_PASSWORD,
    E2E_CRON_SECRET,
    MOCK_WEBHOOK_SECRET,
    ...secretValues(),
  ]);
  if (findings.length > 0) {
    const detail = findings
      .slice(0, 20)
      .map((finding) => `${finding.kind} (ligne ${finding.line})`)
      .join(', ');
    throw new Error(`Journal du serveur : ${findings.length} donnée(s) à ne pas journaliser : ${detail}.`);
  }
  console.log(`[E2E] journal du serveur relu (${log.split('\n').length} lignes) : aucune donnée personnelle.`);
}
