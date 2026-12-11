#!/usr/bin/env node
/**
 * Restauration des PHOTOS depuis une sauvegarde chiffrée (docs/runbooks/restauration.md, section 7).
 *
 *   RESTORE_STORAGE_ENDPOINT=… RESTORE_STORAGE_REGION=… RESTORE_STORAGE_ACCESS_KEY_ID=… RESTORE_STORAGE_SECRET_ACCESS_KEY=… \
 *   node scripts/backup/restore-photos.mjs --archive <photos-….tar.age> --identity <cle-privee.txt> --confirm-target <référence>
 *
 * Déroulé : garde de la cible (mêmes règles que pour la base) → déchiffrement → liste des membres → empreintes de CHAQUE fichier contre le
 * manifeste → les compartiments du manifeste existent sur la cible → envoi (jamais de suppression) → comptage de chaque compartiment,
 * comparé au manifeste.
 *
 * La cible est un environnement VIERGE (ses compartiments existent, grâce aux migrations, mais sont vides) : l'égalité des comptages le prouve.
 * Une restauration de la base se fait avant, avec restore.mjs ; les deux sont indépendantes.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { decryptFile } from './lib/age.mjs';
import { extractPhotosArchive } from './lib/archive.mjs';
import {
  assertAws,
  bucketSummary,
  diffBuckets,
  hashTree,
  listBuckets,
  parsePhotosManifest,
  PHOTOS_DIR,
  PHOTOS_MANIFEST_FILE,
  storageFromEnv,
  uploadBucket,
  validateStorage,
} from './lib/photos.mjs';
import { scrubSecrets } from './lib/scrub.mjs';
import { checkRestoreTarget } from './lib/target-guard.mjs';

/** Les fichiers extraits doivent être EXACTEMENT ceux du manifeste (mêmes chemins, tailles, empreintes) : sinon l'archive est refusée. */
function assertTreeMatchesManifest(manifest, files) {
  const key = (file) => `${file.bucket}/${file.path}`;
  const actual = new Map(files.map((file) => [key(file), file]));
  if (actual.size !== manifest.files.length) {
    throw new Error("Archive altérée : le nombre de fichiers ne correspond pas au manifeste.");
  }
  for (const expected of manifest.files) {
    const found = actual.get(key(expected));
    if (!found || found.bytes !== expected.bytes || found.sha256 !== expected.sha256) {
      throw new Error("Archive altérée : l'empreinte ou la taille d'un fichier ne correspond pas au manifeste.");
    }
  }
}

/**
 * Restaure `archive` sur la cible. Lève une erreur au moindre doute. Retourne { buckets, files, totalBytes, durationMs, kind }.
 */
export async function restorePhotos({
  archive,
  identityFile,
  storage,
  confirmRef,
  allowProduction = false,
  env = process.env,
  workRoot = tmpdir(),
}) {
  validateStorage(storage);
  const decision = checkRestoreTarget({ url: storage.endpoint, confirmRef, allowProduction, env });
  if (!decision.ok) throw new Error(decision.reason);
  assertAws();
  const started = Date.now();

  const workDir = mkdtempSync(join(workRoot, 'voiresto-restauration-photos-'));
  try {
    decryptFile({ input: archive, output: join(workDir, 'archive.tar'), identityFile });
    extractPhotosArchive(workDir);
    const manifest = parsePhotosManifest(readFileSync(join(workDir, PHOTOS_MANIFEST_FILE), 'utf8'));
    const objectsDir = join(workDir, PHOTOS_DIR);
    mkdirSync(objectsDir, { recursive: true });
    assertTreeMatchesManifest(manifest, await hashTree(objectsDir));

    const wanted = Object.keys(manifest.buckets);
    const present = new Set(listBuckets(storage));
    const missing = wanted.filter((bucket) => !present.has(bucket));
    if (missing.length > 0) {
      throw new Error(
        `La cible n'a pas ${missing.length} des compartiments de la sauvegarde : appliquer d'abord les migrations du dépôt (supabase db push).`,
      );
    }

    for (const bucket of wanted) {
      mkdirSync(join(objectsDir, bucket), { recursive: true });
      if (manifest.buckets[bucket].files > 0) uploadBucket(storage, join(objectsDir, bucket), bucket);
    }

    const found = Object.fromEntries(wanted.map((bucket) => [bucket, bucketSummary(storage, bucket)]));
    const differences = diffBuckets(manifest.buckets, found);
    if (differences.length > 0) {
      const detail = differences
        .slice(0, 10)
        .map((d) => `${d.bucket} : attendu ${d.expected.files} fichier(s), trouvé ${d.actual === null ? 'compartiment absent' : d.actual.files}`)
        .join('\n');
      throw new Error(
        `Comptage différent après restauration (${differences.length} compartiment(s)) : la cible n'était peut-être pas vierge.\n${detail}`,
      );
    }
    return {
      buckets: wanted.length,
      files: manifest.totalFiles,
      totalBytes: manifest.totalBytes,
      durationMs: Date.now() - started,
      kind: decision.kind,
    };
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
      'confirm-target': { type: 'string' },
      'allow-production': { type: 'boolean', default: false },
    },
  });
  if (!values.archive || !values.identity) throw new Error('Options --archive et --identity obligatoires.');
  const storage = storageFromEnv(env, 'RESTORE_STORAGE');
  if (storage === null) throw new Error('Cible absente : variables RESTORE_STORAGE_* à renseigner.');

  const result = await restorePhotos({
    archive: resolve(values.archive),
    identityFile: resolve(values.identity),
    storage,
    confirmRef: values['confirm-target'],
    allowProduction: values['allow-production'],
    env,
  });
  console.log(
    `Photos restaurées (${result.kind}) : ${result.buckets} compartiments, ${result.files} fichiers, ` +
      `comptages identiques au manifeste, ${(result.durationMs / 1000).toFixed(0)} s.`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    const secrets = [process.env.RESTORE_STORAGE_ACCESS_KEY_ID, process.env.RESTORE_STORAGE_SECRET_ACCESS_KEY];
    console.error(scrubSecrets(error instanceof Error ? error.message : String(error), secrets));
    process.exit(1);
  });
}
