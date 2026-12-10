#!/usr/bin/env node
/**
 * Restauration d'une sauvegarde chiffrée (docs/runbooks/restauration.md).
 *
 *   node scripts/backup/restore.mjs --archive <fichier.tar.age> --identity <cle-privee.txt> --target local
 *   RESTORE_DB_URL=… node scripts/backup/restore.mjs --archive … --identity … --confirm-target <référence>
 *
 * Déroulé : garde de la cible → déchiffrement → liste des membres de l'archive → empreintes du manifeste →
 * compatibilité des migrations → VIDAGE des tables de la sauvegarde puis chargement des données (UNE transaction : tout
 * ou rien) → comptage des lignes de chaque table, comparé au manifeste.
 *
 * La cible est un environnement vierge : base locale, ou projet de préproduction dont les migrations sont appliquées. La
 * production n'est acceptée qu'avec --allow-production ET --confirm-target (garde : lib/target-guard.mjs).
 *
 * Le dossier de travail contient les données EN CLAIR : il est supprimé dans tous les cas.
 */
import { createReadStream, createWriteStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { decryptFile } from './lib/age.mjs';
import { DATA_FILE, extractArchive, MANIFEST_FILE, MIGRATIONS_FILE } from './lib/archive.mjs';
import { appliedMigrations, countRows, localDatabaseUrl, runSqlFile } from './lib/database.mjs';
import { diffRowCounts, parseManifest, sha256File } from './lib/manifest.mjs';
import { scrubSecrets } from './lib/scrub.mjs';
import { checkRestoreTarget } from './lib/target-guard.mjs';

const quote = (value) => `"${value.replaceAll('"', '""')}"`;

/** « schéma.table » → « "schéma"."table" ». */
function qualified(table) {
  const [schema, ...rest] = table.split('.');
  return `${quote(schema)}.${quote(rest.join('.'))}`;
}

/**
 * Début du script de chargement : déclencheurs neutralisés (donc aucune contrainte de clé étrangère vérifiée pendant le chargement), puis
 * VIDAGE des tables de la sauvegarde. Un « DELETE » et non un « TRUNCATE ... CASCADE » : TRUNCATE exige un droit que le rôle « postgres »
 * n'a pas sur certaines tables de Storage (échec constaté sur storage.buckets_vectors), et sa cascade viderait des tables qui ne sont pas
 * dans la sauvegarde.
 */
export function buildPrelude(tables) {
  const deletions = tables.map((table) => `DELETE FROM ${qualified(table)};`);
  return ['SET session_replication_role = replica;', ...deletions, ''].join('\n');
}

/**
 * Restaure `archive` sur la cible. Lève une erreur au moindre doute (cible refusée, archive altérée, migrations
 * incompatibles, comptages différents). Retourne { tables, totalRows, durationMs, kind }.
 */
export async function restoreBackup({
  archive,
  identityFile,
  url,
  confirmRef,
  allowProduction = false,
  env = process.env,
  workRoot = tmpdir(),
}) {
  const decision = checkRestoreTarget({ url, confirmRef, allowProduction, env });
  if (!decision.ok) throw new Error(decision.reason);
  const target = { url, local: decision.kind === 'local' };
  const started = Date.now();

  const workDir = mkdtempSync(join(workRoot, 'voiresto-restauration-'));
  try {
    decryptFile({ input: archive, output: join(workDir, 'archive.tar'), identityFile });
    extractArchive(workDir);

    const manifest = parseManifest(readFileSync(join(workDir, MANIFEST_FILE), 'utf8'));
    for (const file of manifest.files) {
      const actual = await sha256File(join(workDir, file.name));
      if (actual !== file.sha256) {
        throw new Error(`Archive altérée : l'empreinte d'un fichier (${file.name}) ne correspond pas au manifeste.`);
      }
    }
    if (!readFileSync(join(workDir, DATA_FILE), 'utf8').slice(-2000).includes('PostgreSQL database dump complete')) {
      throw new Error('Archive refusée : le fichier de données est tronqué.');
    }

    // Les données d'une sauvegarde ne se chargent que dans une base au moins aussi récente.
    const wanted = JSON.parse(readFileSync(join(workDir, MIGRATIONS_FILE), 'utf8')).versions;
    const present = new Set(appliedMigrations(target));
    const missing = wanted.filter((version) => !present.has(version));
    if (missing.length > 0) {
      throw new Error(
        `La base cible est en retard de ${missing.length} migration(s) sur la sauvegarde : appliquer d'abord les migrations du dépôt (supabase db push).`,
      );
    }

    const tables = Object.keys(manifest.rows);
    const script = join(workDir, 'restauration.sql');
    writeFileSync(script, buildPrelude(tables));
    await pipeline(createReadStream(join(workDir, DATA_FILE)), createWriteStream(script, { flags: 'a' }));
    runSqlFile({ url: target.local ? localDatabaseUrl() : url }, script);

    const differences = diffRowCounts(manifest.rows, countRows(target, tables));
    if (differences.length > 0) {
      const detail = differences
        .slice(0, 10)
        .map((d) => `${d.table} : attendu ${d.expected}, trouvé ${d.actual ?? 'table absente'}`)
        .join('\n');
      throw new Error(`Comptage différent après restauration (${differences.length} table(s)) :\n${detail}`);
    }
    return { tables: tables.length, totalRows: manifest.totalRows, durationMs: Date.now() - started, kind: decision.kind };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      archive: { type: 'string' },
      identity: { type: 'string' },
      target: { type: 'string' },
      'confirm-target': { type: 'string' },
      'allow-production': { type: 'boolean', default: false },
    },
  });
  if (!values.archive || !values.identity) throw new Error('Options --archive et --identity obligatoires.');
  const url = values.target === 'local' ? localDatabaseUrl() : env.RESTORE_DB_URL;
  if (!url) throw new Error('Cible absente : --target local, ou variable RESTORE_DB_URL.');

  const result = await restoreBackup({
    archive: resolve(values.archive),
    identityFile: resolve(values.identity),
    url,
    confirmRef: values['confirm-target'],
    allowProduction: values['allow-production'],
    env,
  });
  console.log(
    `Restauration réussie (${result.kind}) : ${result.tables} tables, ${result.totalRows} lignes, ` +
      `comptages identiques au manifeste, ${(result.durationMs / 1000).toFixed(0)} s.`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(scrubSecrets(error instanceof Error ? error.message : String(error), [process.env.RESTORE_DB_URL]));
    process.exit(1);
  });
}
