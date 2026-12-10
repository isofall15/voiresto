#!/usr/bin/env node
/**
 * Sauvegarde chiffrée de la base (docs/runbooks/restauration.md).
 *
 *   BACKUP_DB_URL=… BACKUP_AGE_RECIPIENT=age1… node scripts/backup/backup.mjs --out <dossier>
 *   node scripts/backup/backup.mjs --local --recipient age1… --out <dossier>       (base locale : essais)
 *
 * Produit UN fichier « voiresto-<horodatage>.tar.age » : une archive (structure, données, migrations appliquées,
 * manifeste avec empreintes et comptages) chiffrée avec la clé PUBLIQUE age. Le dossier de travail en clair est supprimé
 * dans tous les cas, même en cas d'erreur.
 *
 * Journal : uniquement des TOTAUX (nombre de tables, de lignes, taille). Le journal d'un workflow d'un dépôt public est
 * lisible par tous : ni nom de table, ni valeur, ni adresse de base n'y figure.
 */
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { encryptFile, assertPublicRecipient } from './lib/age.mjs';
import {
  createArchive,
  DATA_FILE,
  MANIFEST_FILE,
  MIGRATIONS_FILE,
  SCHEMA_FILE,
} from './lib/archive.mjs';
import { appliedMigrations, dumpData, dumpSchema } from './lib/database.mjs';
import { buildManifest, countCopyRowsInFile, sha256File } from './lib/manifest.mjs';
import { backupFileName } from './lib/retention.mjs';
import { scrubSecrets } from './lib/scrub.mjs';

const DUMP_COMPLETE_MARKER = 'PostgreSQL database dump complete';

/** Un export interrompu (connexion coupée) ne doit jamais être chiffré, publié puis pris pour une sauvegarde. */
function assertDumpComplete(file, label) {
  const size = statSync(file).size;
  const tail = readFileSync(file, 'utf8').slice(-2000);
  if (size === 0 || !tail.includes(DUMP_COMPLETE_MARKER)) {
    throw new Error(`Export incomplet (${label}) : la sauvegarde est abandonnée.`);
  }
}

function describeFile(directory, name) {
  return { name, bytes: statSync(join(directory, name)).size };
}

/**
 * Crée la sauvegarde. `target` : { url } pour une base distante, { local: true } pour la pile locale.
 * Retourne { file, name, bytes, sha256, tables, totalRows }.
 */
export async function createBackup({ target, recipient, outDir, now = new Date(), source = {}, minimumRows = 1 }) {
  assertPublicRecipient(recipient);
  mkdirSync(outDir, { recursive: true });
  const workDir = mkdtempSync(join(outDir, '.travail-'));
  try {
    const schemaPath = join(workDir, SCHEMA_FILE);
    const dataPath = join(workDir, DATA_FILE);

    dumpSchema(target, schemaPath);
    assertDumpComplete(schemaPath, 'structure');
    dumpData(target, dataPath);
    assertDumpComplete(dataPath, 'données');

    const versions = appliedMigrations(target);
    writeFileSync(join(workDir, MIGRATIONS_FILE), `${JSON.stringify({ versions }, null, 2)}\n`);

    const rows = await countCopyRowsInFile(dataPath);
    const totalRows = Object.values(rows).reduce((sum, count) => sum + count, 0);
    if (Object.keys(rows).length === 0 || totalRows < minimumRows) {
      throw new Error("L'export ne contient aucune donnée : la sauvegarde est abandonnée.");
    }

    const files = [];
    for (const name of [SCHEMA_FILE, DATA_FILE, MIGRATIONS_FILE]) {
      files.push({ ...describeFile(workDir, name), sha256: await sha256File(join(workDir, name)) });
    }
    const manifest = buildManifest({
      createdAt: now,
      files,
      rows,
      source: { ...source, migrations: versions.length },
    });
    writeFileSync(join(workDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);

    createArchive(workDir);
    const name = backupFileName(now);
    const file = join(outDir, name);
    encryptFile({ input: join(workDir, 'archive.tar'), output: file, recipient });

    return {
      file,
      name,
      bytes: statSync(file).size,
      sha256: await sha256File(file),
      tables: Object.keys(rows).length,
      totalRows,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      out: { type: 'string' },
      local: { type: 'boolean', default: false },
      recipient: { type: 'string' },
    },
  });
  const url = env.BACKUP_DB_URL;
  const recipient = values.recipient ?? env.BACKUP_AGE_RECIPIENT;
  if (!values.out) throw new Error('Option --out <dossier> obligatoire.');
  if (!values.local && !url) throw new Error('Variable BACKUP_DB_URL absente (ou utiliser --local pour la base locale).');

  const started = Date.now();
  const result = await createBackup({
    target: values.local ? { local: true } : { url },
    recipient,
    outDir: resolve(values.out),
    source: {
      gitSha: env.GITHUB_SHA ?? null,
      run: env.GITHUB_RUN_ID ?? null,
      tool: 'voiresto-backup/1',
    },
  });
  console.log(
    `Sauvegarde créée : ${result.name} — ${result.tables} tables, ${result.totalRows} lignes, ` +
      `${(result.bytes / 1024).toFixed(0)} Kio chiffrés, ${((Date.now() - started) / 1000).toFixed(0)} s.`,
  );
  console.log(`sha256 : ${result.sha256}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(scrubSecrets(error instanceof Error ? error.message : String(error), [process.env.BACKUP_DB_URL]));
    process.exit(1);
  });
}
