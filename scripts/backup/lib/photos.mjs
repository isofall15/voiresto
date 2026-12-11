/**
 * Sauvegarde des PHOTOS (compartiments du stockage Supabase), phase 31, docs/runbooks/restauration.md section 8.
 *
 * Les fichiers ne sont pas dans la base : on les lit par le protocole S3 du stockage, avec le client « aws » (déjà installé chez GitHub,
 * aucune dépendance ajoutée). La clé d'accès S3 donne un accès COMPLET à tous les compartiments (lecture, écriture, suppression ; elle ignore
 * la sécurité par ligne et n'existe pas en lecture seule) : exception documentée, docs/security.md section 17.2. Pour la limiter :
 *  - elle n'est donnée qu'à l'étape qui en a besoin, jamais à tout le job ;
 *  - elle passe par l'ENVIRONNEMENT du processus, jamais par les arguments de la commande ;
 *  - ce module n'utilise JAMAIS « --delete » : ni la sauvegarde ni la restauration ne suppriment un fichier du stockage.
 *
 * Modules purs pour la plupart (arguments, validations, manifeste) : testables sans réseau. Les entrées-sorties sont à la fin.
 */
import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isLocalUrl } from '../../../src/lib/env/safety.ts';
import { PHOTOS_DIR, PHOTOS_MANIFEST_FILE } from './archive.mjs';
import { execute, stepFailure } from './exec.mjs';

export { PHOTOS_DIR, PHOTOS_MANIFEST_FILE };
export const PHOTOS_MANIFEST_FORMAT = 1;

const SHA256 = /^[0-9a-f]{64}$/;
const BUCKET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/**
 * Taille maximale d'un fichier déposé dans une release GitHub : 2 Gio. On s'arrête un peu avant, avec un message clair, plutôt que de
 * laisser le dépôt échouer en fin de course (le plan gratuit de Supabase plafonne le stockage à 1 Go : la marge est large pour l'instant).
 */
export const MAX_UPLOAD_BYTES = Math.floor(1.9 * 1024 * 1024 * 1024);

export function assertUploadable(bytes) {
  if (bytes > MAX_UPLOAD_BYTES) {
    throw new Error(
      `Le fichier chiffré des photos (${(bytes / 1024 ** 3).toFixed(2)} Gio) dépasse la limite d'un fichier de GitHub (2 Gio) : ` +
        'il faut découper la sauvegarde des photos (docs/runbooks/restauration.md, section 8).',
    );
  }
}

/** Nom de compartiment sûr : un seul segment, sans « .. », sans séparateur. */
export function assertSafeBucketName(name) {
  if (typeof name !== 'string' || !BUCKET.test(name) || name.includes('..')) {
    throw new Error('Nom de compartiment refusé : caractères inattendus.');
  }
}

/**
 * Chemin d'un objet dans un compartiment : relatif, sans segment vide, « . » ou « .. », sans barre oblique inverse, octet nul, lettre de
 * lecteur ni barre finale. Le message ne reprend jamais le chemin (il peut contenir un identifiant).
 */
export function assertSafeObjectKey(key) {
  const bad =
    typeof key !== 'string' ||
    key === '' ||
    key.startsWith('/') ||
    key.endsWith('/') ||
    key.includes('\\') ||
    key.includes('\u0000') ||
    /^[A-Za-z]:/.test(key) ||
    key.split('/').some((segment) => segment === '' || segment === '.' || segment === '..');
  if (bad) throw new Error("Chemin d'objet refusé : ni absolu, ni « .. », ni segment vide.");
}

/** Vérifie la configuration du stockage ; les messages ne citent jamais une clé. */
export function validateStorage(storage) {
  let url;
  try {
    url = new URL(storage?.endpoint ?? '');
  } catch {
    throw new Error("Adresse du stockage invalide (attendu : https://<référence>.storage.supabase.co/storage/v1/s3).");
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalUrl(storage.endpoint))) {
    throw new Error("Adresse du stockage refusée : elle doit être en https (seule la pile locale est admise en http).");
  }
  if (!storage.region) throw new Error('Région du stockage absente.');
  if (!storage.accessKeyId) throw new Error("Identifiant de la clé d'accès du stockage absent.");
  if (!storage.secretAccessKey) throw new Error("Clé secrète d'accès du stockage absente.");
}

/**
 * Lecture de la configuration dans l'environnement : <préfixe>_ENDPOINT, _REGION, _ACCESS_KEY_ID, _SECRET_ACCESS_KEY.
 * Retourne null si AUCUNE des quatre n'est donnée (photos non configurées) ; lève une erreur si la configuration est partielle.
 */
export function storageFromEnv(env, prefix) {
  const names = ['ENDPOINT', 'REGION', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY'].map((suffix) => `${prefix}_${suffix}`);
  const given = names.filter((name) => env[name]);
  if (given.length === 0) return null;
  if (given.length < names.length) {
    throw new Error(`Configuration du stockage incomplète : il manque ${names.filter((name) => !env[name]).join(', ')}.`);
  }
  const storage = {
    endpoint: env[names[0]],
    region: env[names[1]],
    accessKeyId: env[names[2]],
    secretAccessKey: env[names[3]],
  };
  validateStorage(storage);
  return storage;
}

/** Environnement du client « aws » : clés et région ; sommes de contrôle seulement si exigées (compatibilité des services S3 tiers). */
export function storageEnv(storage) {
  return {
    AWS_ACCESS_KEY_ID: storage.accessKeyId,
    AWS_SECRET_ACCESS_KEY: storage.secretAccessKey,
    AWS_DEFAULT_REGION: storage.region,
    AWS_REQUEST_CHECKSUM_CALCULATION: 'when_required',
    AWS_RESPONSE_CHECKSUM_VALIDATION: 'when_required',
    AWS_EC2_METADATA_DISABLED: 'true',
    AWS_PAGER: '',
  };
}

export const listBucketsArgs = (storage) => [
  's3api',
  'list-buckets',
  '--query',
  'Buckets[].Name',
  '--output',
  'json',
  '--endpoint-url',
  storage.endpoint,
];

export const syncDownArgs = (storage, bucket, directory) => [
  's3',
  'sync',
  `s3://${bucket}`,
  directory,
  '--endpoint-url',
  storage.endpoint,
  '--only-show-errors',
];

export const syncUpArgs = (storage, directory, bucket) => [
  's3',
  'sync',
  directory,
  `s3://${bucket}`,
  '--endpoint-url',
  storage.endpoint,
  '--only-show-errors',
];

export const summaryArgs = (storage, bucket) => [
  's3',
  'ls',
  `s3://${bucket}`,
  '--recursive',
  '--summarize',
  '--endpoint-url',
  storage.endpoint,
];

/** Noms des compartiments, triés ; chaque nom est validé. */
export function parseBucketList(stdout) {
  let names;
  try {
    names = JSON.parse(stdout);
  } catch {
    throw new Error('Liste des compartiments illisible.');
  }
  if (!Array.isArray(names)) throw new Error('Liste des compartiments illisible.');
  for (const name of names) assertSafeBucketName(name);
  return [...names].sort();
}

/** « Total Objects » et « Total Size » de la sortie de « aws s3 ls --summarize ». */
export function parseSummary(stdout) {
  const files = /Total Objects:\s*(\d+)/.exec(stdout);
  const bytes = /Total Size:\s*(\d+)/.exec(stdout);
  if (!files || !bytes) throw new Error('Résumé du compartiment illisible.');
  return { files: Number(files[1]), bytes: Number(bytes[1]) };
}

// ── Manifeste ─────────────────────────────────────────────────────────────────────────────────────────────

const byBucketThenPath = (a, b) =>
  a.bucket === b.bucket ? (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) : a.bucket < b.bucket ? -1 : 1;

/**
 * Manifeste : chaque fichier (compartiment, chemin, taille, empreinte SHA-256) et les totaux par compartiment. `buckets` liste TOUS les
 * compartiments vus, même vides : une restauration doit retrouver un compartiment vide comme les autres.
 */
export function buildPhotosManifest({ createdAt, files, source = {}, buckets = [] }) {
  const sorted = [...files].sort(byBucketThenPath);
  const summary = {};
  for (const name of [...buckets].sort()) summary[name] = { files: 0, bytes: 0 };
  for (const file of sorted) {
    summary[file.bucket] ??= { files: 0, bytes: 0 };
    summary[file.bucket].files += 1;
    summary[file.bucket].bytes += file.bytes;
  }
  return {
    format: PHOTOS_MANIFEST_FORMAT,
    createdAt: createdAt.toISOString(),
    source,
    buckets: Object.fromEntries(Object.entries(summary).sort(([a], [b]) => (a < b ? -1 : 1))),
    totalFiles: sorted.length,
    totalBytes: sorted.reduce((sum, file) => sum + file.bytes, 0),
    files: sorted.map(({ bucket, path, bytes, sha256 }) => ({ bucket, path, bytes, sha256 })),
  };
}

/** Relit et VALIDE un manifeste : toute incohérence (format, chemin dangereux, empreinte, doublon, total) refuse l'archive. */
export function parsePhotosManifest(text) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new Error('Manifeste des photos illisible.');
  }
  if (manifest?.format !== PHOTOS_MANIFEST_FORMAT) throw new Error('Format de manifeste des photos non reconnu.');
  if (!Array.isArray(manifest.files) || typeof manifest.buckets !== 'object' || manifest.buckets === null) {
    throw new Error('Manifeste des photos incomplet.');
  }
  const seen = new Set();
  const recount = {};
  let totalBytes = 0;
  for (const file of manifest.files) {
    assertSafeBucketName(file.bucket);
    assertSafeObjectKey(file.path);
    if (!SHA256.test(file.sha256 ?? '')) throw new Error('Manifeste des photos altéré : empreinte invalide.');
    if (!Number.isSafeInteger(file.bytes) || file.bytes < 0) throw new Error('Manifeste des photos altéré : taille invalide.');
    const id = `${file.bucket}/${file.path}`;
    if (seen.has(id)) throw new Error('Manifeste des photos altéré : fichier en double.');
    seen.add(id);
    recount[file.bucket] ??= { files: 0, bytes: 0 };
    recount[file.bucket].files += 1;
    recount[file.bucket].bytes += file.bytes;
    totalBytes += file.bytes;
  }
  if (manifest.totalFiles !== manifest.files.length || manifest.totalBytes !== totalBytes) {
    throw new Error("Manifeste des photos altéré : le total de fichiers ou d'octets ne correspond pas aux fichiers.");
  }
  for (const [name, expected] of Object.entries(manifest.buckets)) {
    assertSafeBucketName(name);
    const actual = recount[name] ?? { files: 0, bytes: 0 };
    if (expected.files !== actual.files || expected.bytes !== actual.bytes) {
      throw new Error('Manifeste des photos altéré : un total par compartiment ne correspond pas aux fichiers.');
    }
  }
  for (const name of Object.keys(recount)) {
    if (!(name in manifest.buckets)) throw new Error('Manifeste des photos altéré : un compartiment manque dans les totaux.');
  }
  return manifest;
}

/** Écarts entre les totaux attendus (manifeste) et constatés, par compartiment. `actual` null = compartiment absent. */
export function diffBuckets(expected, actual) {
  const differences = [];
  for (const [bucket, want] of Object.entries(expected)) {
    const got = actual[bucket] ?? null;
    if (got === null || got.files !== want.files || got.bytes !== want.bytes) {
      differences.push({ bucket, expected: want, actual: got });
    }
  }
  return differences;
}

// ── Entrées-sorties ───────────────────────────────────────────────────────────────────────────────────────

function awsBinary() {
  return process.env.AWS_BIN || 'aws';
}

/** Version du client « aws », ou null s'il est introuvable (variable AWS_BIN pour en désigner un autre). */
export function awsVersion() {
  const result = execute(awsBinary(), ['--version']);
  return result.status === 0 ? `${result.stdout}${result.stderr}`.trim().split('\n')[0] : null;
}

/** Échoue avec un message clair si le client « aws » manque (installé d'office chez GitHub ; en local : https://aws.amazon.com/cli/). */
export function assertAws() {
  if (awsVersion() === null) {
    throw new Error(
      "Le client « aws » est introuvable : l'installer (https://aws.amazon.com/cli/) ou renseigner AWS_BIN. Il est fourni d'office sur les machines de GitHub.",
    );
  }
}

/** Exécute « aws » avec les clés dans l'environnement ; la sortie est expurgée des clés. */
export function runAws(storage, args, step) {
  const result = execute(awsBinary(), args, {
    env: storageEnv(storage),
    secrets: [storage.accessKeyId, storage.secretAccessKey],
  });
  if (result.status !== 0) throw stepFailure(step, result);
  return result;
}

/** Noms de tous les compartiments du stockage. */
export function listBuckets(storage) {
  return parseBucketList(runAws(storage, listBucketsArgs(storage), 'liste des compartiments').stdout);
}

/** Nombre de fichiers et octets d'un compartiment, tels que le stockage les annonce. */
export function bucketSummary(storage, bucket) {
  return parseSummary(runAws(storage, summaryArgs(storage, bucket), `résumé de ${bucket}`).stdout);
}

/** Copie un compartiment dans un dossier local (un sous-dossier est créé pour chaque compartiment, même vide). */
export function downloadBucket(storage, bucket, directory) {
  runAws(storage, syncDownArgs(storage, bucket, directory), `copie de ${bucket}`);
}

/** Envoie un dossier local dans un compartiment existant, sans jamais rien supprimer. */
export function uploadBucket(storage, directory, bucket) {
  runAws(storage, syncUpArgs(storage, directory, bucket), `envoi vers ${bucket}`);
}

export async function sha256OfFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/**
 * Parcourt « objects/<compartiment>/… » : retourne [{ bucket, path, bytes, sha256 }] trié. Refuse tout ce qui n'est pas un fichier ordinaire
 * (lien symbolique, périphérique) : une archive piégée ne doit pas faire lire un fichier hors de l'arbre.
 */
export async function hashTree(objectsDir) {
  const files = [];
  for (const bucket of readdirSync(objectsDir).sort()) {
    assertSafeBucketName(bucket);
    const stack = [''];
    while (stack.length > 0) {
      const relative = stack.pop();
      for (const entry of readdirSync(join(objectsDir, bucket, relative))) {
        const path = relative === '' ? entry : `${relative}/${entry}`;
        const stats = lstatSync(join(objectsDir, bucket, path));
        if (stats.isDirectory()) {
          stack.push(path);
        } else if (stats.isFile()) {
          assertSafeObjectKey(path);
          files.push({ bucket, path, bytes: stats.size, sha256: await sha256OfFile(join(objectsDir, bucket, path)) });
        } else {
          throw new Error("Archive refusée : elle contient autre chose que des fichiers ordinaires (lien ou fichier spécial).");
        }
      }
    }
  }
  return files.sort(byBucketThenPath);
}
