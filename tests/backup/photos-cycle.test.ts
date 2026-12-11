import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSupabase } from '../../scripts/lib/supabase-cli.mjs';
import { ageVersion, generateIdentity } from '../../scripts/backup/lib/age.mjs';
import { awsVersion, listBuckets, runAws, type StorageConfig } from '../../scripts/backup/lib/photos.mjs';
import { backupFileName } from '../../scripts/backup/lib/retention.mjs';
import { createPhotosBackup } from '../../scripts/backup/photos.mjs';
import { restorePhotos } from '../../scripts/backup/restore-photos.mjs';
import { localSupabase, type LocalSupabase } from '../supabase/helpers';

// CYCLE COMPLET des PHOTOS sur le stockage LOCAL (« npm run test:backup », CI : avec le cycle de la base) :
//   photos d'essai → sauvegarde chiffrée → PERTE (tous les fichiers supprimés) → restauration → preuves :
//   chaque fichier revient identique (empreinte), comptages égaux au manifeste, archive illisible sans la clé, refus d'une cible non vierge.
// Le test VIDE les compartiments du stockage LOCAL (il simule une perte) puis les restaure. Il exige « age » et le client « aws »
// (variables AGE_BIN, AGE_KEYGEN_BIN, AWS_BIN, ou le PATH) : il ÉCHOUE, sans jamais se sauter, s'ils manquent.
const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const runId = randomUUID().slice(0, 8);
const marker = `MARQUEUR-PHOTO-${runId}`;
const BUCKETS = ['restaurant-photos', 'menu-photos', 'ad-images'] as const;

type Sample = { bucket: (typeof BUCKETS)[number]; path: string; content: Buffer };
const samples: Sample[] = [
  { bucket: 'restaurant-photos', path: `essai-${runId}/facade.webp`, content: Buffer.concat([Buffer.from(marker), randomBytes(2048)]) },
  { bucket: 'menu-photos', path: `essai-${runId}/plats/riz.webp`, content: Buffer.concat([Buffer.from(marker), randomBytes(4096)]) },
  { bucket: 'menu-photos', path: `essai-${runId}/plats/poisson.webp`, content: Buffer.concat([Buffer.from(marker), randomBytes(1500)]) },
  { bucket: 'ad-images', path: `essai-${runId}/bandeau.webp`, content: Buffer.concat([Buffer.from(marker), randomBytes(900)]) },
];
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

let local: LocalSupabase;
let admin: SupabaseClient;
let storage: StorageConfig;
let workDir: string;
let identityFile: string;
let recipient: string;
let backup: { file: string; name: string; sha256: string; buckets: number; files: number; totalBytes: number };
const dbBackupName = backupFileName(new Date());

/** Clés S3 de la pile locale, lues dans « supabase status -o env » : seuls les NOMS sont cités si elles manquent. */
function localS3Keys(): Pick<StorageConfig, 'accessKeyId' | 'secretAccessKey' | 'region'> {
  const status = runSupabase(['status', '-o', 'env'], { retries: 2, delayMs: 5000 });
  expect(status.status, `lecture de l'état de la pile : ${status.stderr.slice(-300)}`).toBe(0);
  const values = new Map<string, string>();
  for (const line of status.stdout.split('\n')) {
    const match = /^([A-Z0-9_]+)="?(.*?)"?\s*$/.exec(line.trim());
    if (match) values.set(match[1]!, match[2]!);
  }
  const find = (pattern: RegExp) => [...values].find(([name]) => pattern.test(name))?.[1];
  const accessKeyId = find(/S3.*ACCESS.*KEY.*ID/);
  const secretAccessKey = find(/S3.*(SECRET|ACCESS_KEY_SECRET)/);
  const region = find(/S3.*REGION/) ?? 'local';
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      `Clés S3 de la pile locale introuvables. Variables vues : ${[...values.keys()].filter((name) => /S3|STORAGE/.test(name)).join(', ') || 'aucune'}.`,
    );
  }
  return { accessKeyId, secretAccessKey, region };
}

/** Le stockage redémarre après une réinitialisation de la base : on attend qu'il réponde par le protocole S3. */
async function waitForStorage(): Promise<void> {
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      if (listBuckets(storage).length > 0) return;
    } catch {
      // Service pas encore prêt.
    }
    if (Date.now() > deadline) throw new Error('Le stockage local ne répond pas par le protocole S3.');
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

function emptyAllBuckets(): void {
  for (const bucket of BUCKETS) {
    runAws(storage, ['s3', 'rm', `s3://${bucket}`, '--recursive', '--endpoint-url', storage.endpoint, '--only-show-errors'], `vidage de ${bucket}`);
  }
}

async function readObject(bucket: string, path: string): Promise<Buffer> {
  const downloaded = await admin.storage.from(bucket).download(path);
  expect(downloaded.error, `lecture de ${bucket}/${path}`).toBeNull();
  return Buffer.from(await (downloaded.data as Blob).arrayBuffer());
}

beforeAll(async () => {
  if (ageVersion() === null) {
    throw new Error(
      "L'outil « age » est introuvable : l'installer (https://age-encryption.org) ou renseigner AGE_BIN et AGE_KEYGEN_BIN. " +
        'En intégration continue : scripts/backup/install-age.sh.',
    );
  }
  if (awsVersion() === null) {
    throw new Error("Le client « aws » est introuvable : l'installer (https://aws.amazon.com/cli/) ou renseigner AWS_BIN.");
  }
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
  storage = { endpoint: `${local.url}/storage/v1/s3`, ...localS3Keys() };
  workDir = mkdtempSync(join(tmpdir(), 'voiresto-photos-cycle-'));
  identityFile = join(workDir, 'cle-privee-essai.txt');
  recipient = generateIdentity({ output: identityFile });

  await waitForStorage();
  emptyAllBuckets();
  for (const sample of samples) {
    const uploaded = await admin.storage.from(sample.bucket).upload(sample.path, sample.content, { contentType: 'image/webp' });
    expect(uploaded.error, `dépôt de ${sample.bucket}/${sample.path}`).toBeNull();
  }
}, 240_000);

afterAll(async () => {
  try {
    if (storage) emptyAllBuckets();
  } finally {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  }
}, 120_000);

describe('sauvegarde chiffrée des photos du stockage local', () => {
  it('produit un fichier chiffré, au nom de la sauvegarde de la base, sans rien de lisible', async () => {
    backup = await createPhotosBackup({
      storage,
      recipient,
      outDir: join(workDir, 'sauvegardes'),
      likeFile: dbBackupName,
      source: { tool: 'essai' },
    });
    const bytes = readFileSync(backup.file);

    expect(backup.name).toBe(dbBackupName.replace('voiresto-', 'photos-'));
    expect(backup.buckets).toBeGreaterThanOrEqual(3);
    expect(backup.files).toBe(samples.length);
    expect(backup.totalBytes).toBe(samples.reduce((sum, sample) => sum + sample.content.length, 0));
    // Rien de lisible : ni le marqueur écrit dans chaque photo, ni un nom de fichier, ni le début d'une archive tar.
    expect(bytes.includes(Buffer.from(marker))).toBe(false);
    expect(bytes.includes(Buffer.from('facade.webp'))).toBe(false);
    expect(bytes.subarray(0, 21).toString('latin1')).toBe('age-encryption.org/v1');
  }, 300_000);

  it('laisse le dossier de sortie propre : un seul fichier, aucun dossier de travail en clair', () => {
    expect(readdirSync(join(workDir, 'sauvegardes'))).toEqual([backup.name]);
  });

  it('refuse un nom de référence qui n’est pas une sauvegarde de la base', async () => {
    await expect(
      createPhotosBackup({ storage, recipient, outDir: join(workDir, 'autre'), likeFile: 'nimporte-quoi.tar.age' }),
    ).rejects.toThrow(/--like/);
  });
});

describe('une sauvegarde inutilisable est refusée avant toute écriture', () => {
  it('refuse une mauvaise clé privée', async () => {
    const otherKey = join(workDir, 'autre-cle.txt');
    generateIdentity({ output: otherKey });

    await expect(restorePhotos({ archive: backup.file, identityFile: otherKey, storage, workRoot: workDir })).rejects.toThrow(/déchiffrement/);
  }, 60_000);

  it('refuse une archive modifiée (un octet changé)', async () => {
    const tampered = join(workDir, 'modifiee.tar.age');
    const bytes = readFileSync(backup.file);
    const middle = Math.floor(bytes.length / 2);
    bytes.writeUInt8(bytes.readUInt8(middle) ^ 0xff, middle);
    writeFileSync(tampered, bytes);

    await expect(restorePhotos({ archive: tampered, identityFile, storage, workRoot: workDir })).rejects.toThrow(/déchiffrement/);
  }, 60_000);

  it('refuse la production sans autorisation, et un projet hébergé sans confirmation, avant même de lire l’archive', async () => {
    const production = { ...storage, endpoint: 'https://eutxftaxcrzyassmeufg.storage.supabase.co/storage/v1/s3' };
    await expect(
      restorePhotos({ archive: backup.file, identityFile, storage: production, confirmRef: 'eutxftaxcrzyassmeufg', workRoot: workDir }),
    ).rejects.toThrow(/PRODUCTION/);

    const hosted = { ...storage, endpoint: 'https://abcdefghijklmnopqrst.storage.supabase.co/storage/v1/s3' };
    await expect(restorePhotos({ archive: backup.file, identityFile, storage: hosted, workRoot: workDir })).rejects.toThrow(/confirm/i);
  }, 60_000);

  it('ne laisse aucun dossier de travail en clair après un refus', () => {
    expect(readdirSync(workDir).filter((name) => name.startsWith('voiresto-restauration-photos-'))).toEqual([]);
    expect(existsSync(join(workDir, 'sauvegardes'))).toBe(true);
  });
});

describe('perte des photos puis restauration', () => {
  it('rend chaque photo identique : empreintes, comptages, et un compartiment vide reste vide', async () => {
    // PERTE : tous les fichiers du stockage local disparaissent.
    emptyAllBuckets();
    for (const sample of samples) {
      const lost = await admin.storage.from(sample.bucket).download(sample.path);
      expect(lost.error, `${sample.bucket}/${sample.path} devrait avoir disparu`).not.toBeNull();
    }

    const result = await restorePhotos({ archive: backup.file, identityFile, storage, workRoot: workDir });
    expect(result.kind).toBe('local');
    expect(result.files).toBe(backup.files);
    expect(result.totalBytes).toBe(backup.totalBytes);

    for (const sample of samples) {
      expect(sha(await readObject(sample.bucket, sample.path)), `${sample.bucket}/${sample.path}`).toBe(sha(sample.content));
    }
  }, 300_000);

  it('refuse une cible qui n’est pas vierge : un fichier en trop fait échouer le contrôle des comptages', async () => {
    const extra = await admin.storage.from('menu-photos').upload(`essai-${runId}/en-trop.webp`, randomBytes(300), { contentType: 'image/webp' });
    expect(extra.error).toBeNull();

    await expect(restorePhotos({ archive: backup.file, identityFile, storage, workRoot: workDir })).rejects.toThrow(/Comptage différent/);

    await admin.storage.from('menu-photos').remove([`essai-${runId}/en-trop.webp`]);
  }, 300_000);
});
