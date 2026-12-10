/**
 * Accès à la base pour la sauvegarde et la restauration, par la CLI Supabase du projet (version figée dans
 * package-lock.json : elle lance le bon pg_dump dans Docker, quelle que soit la version de la base) et par psql dans
 * l'image Docker de Supabase. Aucune nouvelle dépendance : tout est déjà requis par « npm run db:start ».
 *
 * Une adresse de base ne passe JAMAIS par un journal : toute sortie est expurgée (exec.mjs, scrub.mjs).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runSupabase, root } from '../../lib/supabase-cli.mjs';
import { execute, stepFailure } from './exec.mjs';
import { scrubSecrets } from './scrub.mjs';

/** Schémas sauvegardés : nos tables, les comptes (Auth) et les fichiers enregistrés (Storage : métadonnées). */
export const DATA_SCHEMAS = ['public', 'auth', 'storage'];

/**
 * Tables exclues : jetons et sessions éphémères. Après une restauration chacun se reconnecte, et aucune session
 * volée ne survit à une restauration. Les comptes, les identités et les seconds facteurs (auth.mfa_factors) sont,
 * eux, bien sauvegardés.
 */
export const EXCLUDED_TABLES = [
  // Sessions et jetons éphémères : inutiles après une restauration (les utilisateurs se reconnectent) et sensibles.
  'auth.sessions',
  'auth.refresh_tokens',
  'auth.one_time_tokens',
  'auth.flow_state',
  'auth.mfa_challenges',
  // Tables techniques gérées par la plateforme (suivi de ses propres migrations, fonctions vectorielles non utilisées) : le rôle
  // « postgres » n'a pas le droit d'y écrire (constaté en local : « permission denied »), et les restaurer ferait régresser la
  // plateforme. Elles sont recréées par Supabase lui-même.
  'auth.schema_migrations',
  'storage.migrations',
  'storage.buckets_vectors',
  'storage.vector_indexes',
];

/** Image Docker qui fournit psql : celle de la base locale si elle tourne, sinon celle de la version figée. */
export const FALLBACK_PSQL_IMAGE = 'public.ecr.aws/supabase/postgres:17.11.0.018';

function targetArgs({ url, local }) {
  if (local) return [];
  if (!url) throw new Error("Adresse de la base absente (variable BACKUP_DB_URL ou RESTORE_DB_URL).");
  return [`--remote=${url}`];
}

/** Lit le port de la base locale dans supabase/config.toml (section [db]). */
export function localDatabasePort() {
  const config = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8');
  const section = config.split(/^\[db\]\s*$/m)[1] ?? '';
  const match = /^port\s*=\s*(\d+)/m.exec(section);
  if (!match) throw new Error('Port de la base locale introuvable dans supabase/config.toml.');
  return Number(match[1]);
}

export function localDatabaseUrl() {
  return `postgresql://postgres:postgres@127.0.0.1:${localDatabasePort()}/postgres`;
}

function cli(args, target, step) {
  const result = runSupabase(args, { retries: 2, delayMs: 5000 });
  const secrets = [target.url];
  const clean = {
    status: result.status,
    stdout: scrubSecrets(result.stdout, secrets),
    stderr: scrubSecrets(result.stderr, secrets),
  };
  if (clean.status !== 0) throw stepFailure(step, clean);
  return clean;
}

/**
 * Arguments de pg_dump. `data` : les DONNÉES au format COPY (comptage exact des lignes, voir manifest.mjs) des trois
 * schémas, sauf les tables exclues ; `schema` : la structure de `public` (information : la restauration repose sur les
 * migrations). Aucun changement de rôle : « supabase db dump » prend le rôle « postgres » (SET ROLE), qu'un rôle de
 * lecture seule ne peut pas prendre et ne doit pas pouvoir prendre.
 */
export function pgDumpArgs(kind) {
  // --quote-all-identifiers : le comptage du manifeste lit les en-têtes « COPY "schéma"."table" (...) » (manifest.mjs).
  const common = ['--no-owner', '--no-privileges', '--quote-all-identifiers', '--lock-wait-timeout=60000'];
  if (kind === 'data') {
    return [
      '--data-only',
      ...DATA_SCHEMAS.map((schema) => `--schema=${schema}`),
      ...EXCLUDED_TABLES.map((table) => `--exclude-table-data=${table}`),
      ...common,
    ];
  }
  if (kind === 'schema') return ['--schema-only', '--schema=public', ...common];
  throw new Error(`Type d'export inconnu : ${String(kind)}.`);
}

/** Dans le conteneur, l'hôte local de la machine s'appelle host.docker.internal. */
export function urlForContainer(url) {
  const parsed = new URL(url);
  if (['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname)) {
    parsed.hostname = 'host.docker.internal';
  }
  return parsed.toString();
}

/** Adresse de la cible pour un programme lancé dans Docker. */
function containerUrl(target) {
  return urlForContainer(target.local ? localDatabaseUrl() : target.url);
}

/**
 * Lance pg_dump dans l'image Docker de Supabase (celle de la base locale si elle tourne, sinon la version figée) et
 * écrit sa sortie TELLE QUELLE dans `file`. L'adresse de la base passe par une variable d'environnement du conteneur,
 * jamais par une ligne de commande lisible ; seuls les messages d'erreur (stderr) sont expurgés.
 */
function runPgDump(target, kind, file, step) {
  if (!target.local && !target.url) throw new Error('Adresse de la base absente (variable BACKUP_DB_URL ou RESTORE_DB_URL).');
  const url = containerUrl(target);
  const result = execute(
    'docker',
    [
      'run',
      '--rm',
      '--add-host=host.docker.internal:host-gateway',
      '-e',
      'DATABASE_URL',
      psqlImage(),
      'sh',
      '-c',
      'exec pg_dump "$DATABASE_URL" "$@"',
      'pg_dump',
      ...pgDumpArgs(kind),
    ],
    { env: { DATABASE_URL: url }, stdoutFile: file, secrets: [target.url, url] },
  );
  if (result.status !== 0) throw stepFailure(step, result);
}

/** Export de la structure du schéma `public` (information : la restauration repose sur les migrations). */
export function dumpSchema(target, file) {
  runPgDump(target, 'schema', file, 'export de la structure');
}

/** Export des DONNÉES au format COPY (comptage exact des lignes, voir manifest.mjs). */
export function dumpData(target, file) {
  runPgDump(target, 'data', file, 'export des données');
}

/**
 * Lit la réponse JSON de « supabase db query » : soit une enveloppe { rows: [...] } (forme observée en local), soit
 * directement le tableau de lignes. Un refus nomme la FORME reçue (noms de champs et code d'erreur de la CLI, jamais une
 * valeur ni un message) : le journal d'un workflow d'un dépôt public est lisible par tous.
 */
export function parseQueryOutput(stdout, step) {
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`Étape « ${step} » : réponse illisible.`);
  }
  if (Array.isArray(parsed)) return parsed;
  if (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.rows)) return parsed.rows;

  const isObject = parsed !== null && typeof parsed === 'object';
  const fields = isObject
    ? Object.keys(parsed)
        .filter((name) => /^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(name))
        .sort()
        .join(', ')
    : typeof parsed;
  const code = isObject && typeof parsed.error?.code === 'string' && /^[A-Za-z]{1,40}$/.test(parsed.error.code)
    ? `, code ${parsed.error.code}`
    : '';
  throw new Error(`Étape « ${step} » : réponse sans lignes (champs : ${fields || 'aucun'}${code}).`);
}

/** Exécute une requête de LECTURE et retourne les lignes. */
export function queryRows(target, sql, step = 'requête') {
  const result = cli(
    ['db', 'query', '--read-only', '--output-format', 'json', ...targetArgs(target), sql],
    target,
    step,
  );
  return parseQueryOutput(result.stdout, step);
}

/** Versions de migrations appliquées sur la base. */
export function appliedMigrations(target) {
  return queryRows(
    target,
    'select version from supabase_migrations.schema_migrations order by version',
    'lecture des migrations',
  ).map((row) => String(row.version));
}

/** Requête qui compte les lignes de chaque table demandée (« schéma.table »). */
export function countQuery(tables) {
  const parts = tables.map((table) => {
    const [schema, ...rest] = table.split('.');
    const name = rest.join('.');
    const quote = (value) => `"${value.replaceAll('"', '""')}"`;
    const label = `'${table.replaceAll("'", "''")}'`;
    return `select ${label} as table_name, count(*)::bigint as row_count from ${quote(schema)}.${quote(name)}`;
  });
  return parts.join(' union all ');
}

/** Nombre de lignes de chaque table demandée sur la base cible. */
export function countRows(target, tables) {
  if (tables.length === 0) return {};
  const rows = queryRows(target, countQuery(tables), 'comptage des lignes');
  return Object.fromEntries(rows.map((row) => [String(row.table_name), Number(row.row_count)]));
}

/** Nom de l'image à utiliser pour psql. */
export function psqlImage() {
  if (process.env.BACKUP_PSQL_IMAGE) return process.env.BACKUP_PSQL_IMAGE;
  try {
    const out = execFileSync('docker', ['ps', '--filter', 'name=supabase_db_', '--format', '{{.Image}}'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const image = out.split('\n').map((line) => line.trim()).find((line) => line !== '');
    if (image) return image;
  } catch {
    // Docker absent ou arrêté : l'image figée est utilisée.
  }
  return FALLBACK_PSQL_IMAGE;
}

/**
 * Exécute un fichier SQL sur la base cible, dans UNE transaction, en s'arrêtant à la première erreur.
 * La chaîne de connexion passe par une variable d'environnement du conteneur, jamais par une ligne de commande lisible.
 */
export function runSqlFile(target, file) {
  if (!existsSync(file)) throw new Error('Fichier SQL à exécuter introuvable.');
  const url = urlForContainer(target.url);
  const result = execute(
    'docker',
    [
      'run',
      '--rm',
      '-i',
      '--add-host=host.docker.internal:host-gateway',
      '-e',
      'DATABASE_URL',
      psqlImage(),
      'sh',
      '-c',
      'psql "$DATABASE_URL" --quiet --no-psqlrc --set ON_ERROR_STOP=1 --single-transaction --file=-',
    ],
    { stdinFile: file, env: { DATABASE_URL: url }, secrets: [target.url, url] },
  );
  if (result.status !== 0) throw stepFailure('chargement des données', result);
}
