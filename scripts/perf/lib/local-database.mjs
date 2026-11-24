/**
 * Accès des scripts de performance à la base LOCALE (Supabase local, conteneur Docker du projet).
 *
 * Garde-fou : ces scripts ne se connectent JAMAIS par une adresse réseau. Ils passent uniquement par `docker exec` dans le
 * conteneur de la base locale (`supabase_db_<project_id>`), donc ils ne peuvent atteindre ni la préproduction ni la production,
 * quelles que soient les variables d'environnement du poste. Ils génèrent des millions de lignes synthétiques : leur
 * exécution sur une base hébergée serait une faute grave.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Identifiant du projet (clé racine de supabase/config.toml) : le conteneur de la base s'appelle supabase_db_<identifiant>. */
export function projectId(config = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8')) {
  const match = /^project_id\s*=\s*"([^"]+)"/m.exec(config);
  if (!match?.[1]) throw new Error('project_id absent de supabase/config.toml.');
  return match[1];
}

/** Nom du conteneur de la base locale. */
export function containerName(id = projectId()) {
  if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error('Identifiant de projet inattendu.');
  return `supabase_db_${id}`;
}

/**
 * Exécute du SQL dans le conteneur de la base locale (psql, entrée standard). `user` : « postgres » par défaut ;
 * « supabase_admin » (super-utilisateur) pour charger auto_explain. `variables` : variables psql (`-v nom=valeur`), valeurs
 * entières ou mots simples seulement. Retourne { status, stdout, stderr }.
 */
export function runSql(sql, { user = 'postgres', variables = {}, quiet = true } = {}) {
  const args = ['exec', '-i', containerName(), 'psql', '-U', user, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];
  if (quiet) args.push('-q', '-t', '-A');
  for (const [name, value] of Object.entries(variables)) {
    if (!/^[a-z_][a-z0-9_]*$/i.test(name) || !/^[A-Za-z0-9_.-]+$/.test(String(value))) {
      throw new Error(`Variable psql refusée : ${name}.`);
    }
    args.push('-v', `${name}=${value}`);
  }
  const result = spawnSync('docker', args, { input: sql, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** Comme `runSql`, mais lève une erreur claire si psql échoue. */
export function mustRunSql(sql, options) {
  const result = runSql(sql, options);
  if (result.status !== 0) {
    throw new Error(`psql a échoué (code ${result.status}) :\n${result.stderr.trim() || result.stdout.trim()}`);
  }
  return result;
}

/**
 * Lance une commande DANS le conteneur de la base locale (`docker exec`), par exemple `pgbench`. Les arguments sont passés sans
 * interpréteur de commandes côté poste (tableau, pas de chaîne) ; `input` : entrée standard. Retourne { status, stdout, stderr }.
 */
export function execInContainer(command, args = [], { input = '' } = {}) {
  const result = spawnSync('docker', ['exec', '-i', containerName(), command, ...args], {
    input,
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/** Vrai si le conteneur de la base locale tourne. */
export function isDatabaseRunning() {
  const result = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', containerName()], { encoding: 'utf8' });
  return result.status === 0 && result.stdout.trim() === 'true';
}
