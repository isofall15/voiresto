/**
 * Exécution d'une commande externe (age, docker, tar, gh, CLI Supabase) avec sortie EXPURGÉE : tout ce que la
 * commande écrit passe par scrubSecrets avant d'être retourné ou affiché (voir scrub.mjs). Les arguments de la
 * commande ne sont jamais affichés : certains contiennent une chaîne de connexion.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { scrubSecrets } from './scrub.mjs';

/**
 * Exécute `command`. Options : `cwd`, `env` (ajouté à celui du processus), `stdinFile` (fichier lu sur l'entrée
 * standard, sans le charger en mémoire), `stdoutFile` (fichier qui reçoit la sortie standard TELLE QUELLE, sans
 * expurgation : réservé à un export de données, jamais à un message), `secrets` (valeurs à expurger de la sortie).
 * Retourne { status, stdout, stderr } ; `status` vaut 127 si la commande n'existe pas. Avec `stdoutFile`, `stdout` est vide.
 */
export function execute(command, args, { cwd, env, stdinFile, stdoutFile, secrets = [] } = {}) {
  const stdin = stdinFile === undefined ? 'ignore' : openSync(stdinFile, 'r');
  const stdout = stdoutFile === undefined ? 'pipe' : openSync(stdoutFile, 'w');
  try {
    const result = spawnSync(command, args, {
      cwd,
      env: env === undefined ? process.env : { ...process.env, ...env },
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: [stdin, stdout, 'pipe'],
    });
    if (result.error && result.error.code === 'ENOENT') {
      return { status: 127, stdout: '', stderr: `Commande introuvable : ${command}` };
    }
    return {
      status: result.status ?? 1,
      stdout: scrubSecrets(result.stdout ?? '', secrets),
      stderr: scrubSecrets(result.stderr ?? '', secrets),
    };
  } finally {
    if (typeof stdin === 'number') closeSync(stdin);
    if (typeof stdout === 'number') closeSync(stdout);
  }
}

/** Dernières lignes utiles d'une sortie, pour un message d'erreur court. */
export function tail(text, lines = 8) {
  return text.trim().split('\n').slice(-lines).join('\n');
}

/** Erreur lisible pour une étape qui a échoué : nom de l'étape, code, dernières lignes (déjà expurgées). */
export function stepFailure(step, result) {
  const detail = tail(`${result.stderr}\n${result.stdout}`);
  return new Error(`Étape « ${step} » échouée (code ${result.status}).${detail ? `\n${detail}` : ''}`);
}
