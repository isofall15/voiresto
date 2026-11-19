/**
 * Appel de la CLI Supabase installée dans le projet (devDependency « supabase », sans « npx » ni installation
 * globale). Le fichier dist/supabase.js est le lanceur Node du binaire de la plateforme.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = join(root, 'node_modules', 'supabase', 'dist', 'supabase.js');

/**
 * Erreurs de CONNEXION à la pile locale, passagères sur un poste chargé : la base ou un service est en train de
 * redémarrer ou de répondre trop lentement. Une vraie erreur de test (pgTAP « not ok », « Result: FAIL ») ne
 * correspond à aucun de ces motifs : elle n'est jamais rejouée.
 */
const TRANSIENT =
  /DbConnectError|Connection terminated unexpectedly|HealthCheckTimeoutError|ECONNRESET|ECONNREFUSED/i;

/** Vrai si l'exécution a échoué à cause d'une erreur de connexion passagère. */
export function isTransientFailure(result) {
  return result.status !== 0 && TRANSIENT.test(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
}

function sleepSync(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/**
 * Exécute `run` ; en cas d'erreur de connexion passagère, le rejoue au plus `retries` fois, après `delayMs`.
 * Toute autre issue (succès ou échec réel) est retournée aussitôt.
 */
export function withRetries(run, { retries = 0, delayMs = 5000, sleep = sleepSync } = {}) {
  let result = run();
  for (let attempt = 0; attempt < retries && isTransientFailure(result); attempt++) {
    sleep(delayMs);
    result = run();
  }
  return result;
}

function runOnce(args) {
  if (!existsSync(cli)) {
    return { status: 1, stdout: '', stderr: 'CLI Supabase introuvable : exécuter « npm ci ».' };
  }
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/**
 * Exécute la CLI Supabase dans la racine du projet. Retourne { status, stdout, stderr }.
 * `retries` : nombre de nouvelles tentatives en cas d'erreur de connexion passagère (0 par défaut).
 */
export function runSupabase(args, options = {}) {
  return withRetries(() => runOnce(args), options);
}
