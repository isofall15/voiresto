#!/usr/bin/env node
/**
 * Sauvegarde chiffrée des PHOTOS (compartiments du stockage), à côté de celle de la base (docs/runbooks/restauration.md, section 8).
 *
 *   BACKUP_STORAGE_ENDPOINT=… BACKUP_STORAGE_REGION=… BACKUP_STORAGE_ACCESS_KEY_ID=… BACKUP_STORAGE_SECRET_ACCESS_KEY=… \
 *   BACKUP_AGE_RECIPIENT=age1… node scripts/backup/photos.mjs --out <dossier> --like <fichier-de-la-sauvegarde-de-la-base>
 *
 * Déroulé : liste des compartiments → copie locale de chacun → empreintes → contrôle des comptages contre ce que le stockage annonce → archive
 * tar (manifeste + « objects/ ») → chiffrement avec la clé PUBLIQUE age. Le fichier porte le même horodatage que la sauvegarde de la base
 * (option --like) : « publish.mjs attach-photos » le joint à la même release, donc à la même rotation.
 *
 * Le dossier de travail contient les photos EN CLAIR : il est supprimé dans tous les cas. Le journal ne contient que des totaux.
 */
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assertPublicRecipient, encryptFile } from './lib/age.mjs';
import { createPhotosArchive } from './lib/archive.mjs';
import { sha256File } from './lib/manifest.mjs';
import {
  assertAws,
  assertUploadable,
  bucketSummary,
  buildPhotosManifest,
  diffBuckets,
  downloadBucket,
  hashTree,
  listBuckets,
  PHOTOS_DIR,
  PHOTOS_MANIFEST_FILE,
  storageFromEnv,
  validateStorage,
} from './lib/photos.mjs';
import { photosFileName, photosFileNameFor } from './lib/retention.mjs';
import { scrubSecrets } from './lib/scrub.mjs';

/** Totaux par compartiment de ce qui a été effectivement copié. */
function totalsOf(buckets, files) {
  const totals = Object.fromEntries(buckets.map((bucket) => [bucket, { files: 0, bytes: 0 }]));
  for (const file of files) {
    totals[file.bucket].files += 1;
    totals[file.bucket].bytes += file.bytes;
  }
  return totals;
}

/**
 * Crée le fichier chiffré des photos. `storage` : { endpoint, region, accessKeyId, secretAccessKey }. `likeFile` : fichier de la
 * sauvegarde de la base du même jour (le fichier de photos en reprend l'horodatage). Retourne { file, name, bytes, sha256, buckets, files, totalBytes }.
 */
export async function createPhotosBackup({ storage, recipient, outDir, likeFile, now = new Date(), source = {} }) {
  assertPublicRecipient(recipient);
  validateStorage(storage);
  assertAws();
  let name = photosFileName(now);
  if (likeFile !== undefined) {
    name = photosFileNameFor(basename(likeFile));
    if (name === null) throw new Error("Option --like : ce n'est pas le fichier d'une sauvegarde de la base.");
  }
  mkdirSync(outDir, { recursive: true });
  const workDir = mkdtempSync(join(outDir, '.travail-photos-'));
  try {
    const objectsDir = join(workDir, PHOTOS_DIR);
    mkdirSync(objectsDir);
    const buckets = listBuckets(storage);
    for (const bucket of buckets) {
      const directory = join(objectsDir, bucket);
      mkdirSync(directory);
      downloadBucket(storage, bucket, directory);
    }

    const files = await hashTree(objectsDir);
    // Contrôle indépendant : ce que le stockage annonce pour chaque compartiment doit être ce qui a été copié.
    const announced = Object.fromEntries(buckets.map((bucket) => [bucket, bucketSummary(storage, bucket)]));
    const differences = diffBuckets(announced, totalsOf(buckets, files));
    if (differences.length > 0) {
      throw new Error(
        `Copie des photos incomplète : ${differences.length} compartiment(s) diffèrent de ce que le stockage annonce. ` +
          'Une photo a peut-être été ajoutée ou supprimée pendant la copie : relancer la sauvegarde.',
      );
    }

    const manifest = buildPhotosManifest({ createdAt: now, files, source, buckets });
    writeFileSync(join(workDir, PHOTOS_MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
    createPhotosArchive(workDir);
    const file = join(outDir, name);
    encryptFile({ input: join(workDir, 'archive.tar'), output: file, recipient });
    try {
      assertUploadable(statSync(file).size);
    } catch (error) {
      rmSync(file, { force: true });
      throw error;
    }

    return {
      file,
      name,
      bytes: statSync(file).size,
      sha256: await sha256File(file),
      buckets: buckets.length,
      files: manifest.totalFiles,
      totalBytes: manifest.totalBytes,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const { values } = parseArgs({
    args: argv,
    options: { out: { type: 'string' }, like: { type: 'string' }, recipient: { type: 'string' } },
  });
  if (!values.out) throw new Error('Option --out <dossier> obligatoire.');
  const storage = storageFromEnv(env, 'BACKUP_STORAGE');
  if (storage === null) throw new Error('Stockage non configuré : variables BACKUP_STORAGE_* absentes.');

  const started = Date.now();
  const result = await createPhotosBackup({
    storage,
    recipient: values.recipient ?? env.BACKUP_AGE_RECIPIENT,
    outDir: resolve(values.out),
    likeFile: values.like === undefined ? undefined : resolve(values.like),
    source: { gitSha: env.GITHUB_SHA ?? null, run: env.GITHUB_RUN_ID ?? null, tool: 'voiresto-backup-photos/1' },
  });
  console.log(
    `Photos sauvegardées : ${result.name} — ${result.buckets} compartiments, ${result.files} fichiers, ` +
      `${(result.totalBytes / 1024).toFixed(0)} Kio de photos, ${(result.bytes / 1024).toFixed(0)} Kio chiffrés, ${((Date.now() - started) / 1000).toFixed(0)} s.`,
  );
  console.log(`sha256 : ${result.sha256}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    const secrets = [process.env.BACKUP_STORAGE_ACCESS_KEY_ID, process.env.BACKUP_STORAGE_SECRET_ACCESS_KEY];
    console.error(scrubSecrets(error instanceof Error ? error.message : String(error), secrets));
    process.exit(1);
  });
}
