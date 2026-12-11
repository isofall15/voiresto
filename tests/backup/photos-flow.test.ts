import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ageVersion, encryptFile, generateIdentity } from '../../scripts/backup/lib/age.mjs';
import { createPhotosArchive } from '../../scripts/backup/lib/archive.mjs';
import { buildPhotosManifest, hashTree, PHOTOS_DIR, PHOTOS_MANIFEST_FILE, type StorageConfig } from '../../scripts/backup/lib/photos.mjs';
import { scrubSecrets } from '../../scripts/backup/lib/scrub.mjs';
import { createPhotosBackup } from '../../scripts/backup/photos.mjs';
import { restorePhotos } from '../../scripts/backup/restore-photos.mjs';

// DÉROULÉ des photos avec un stockage S3 SIMULÉ en mémoire (le vrai client « aws » est remplacé par une imitation de ses quatre commandes).
// Il vérifie tout ce que fait NOTRE code autour : archive, manifeste, empreintes, chiffrement, refus, comptages. Le vrai protocole S3 est
// éprouvé par photos-cycle.test.ts (pile locale, CI). Exige « age » (AGE_BIN et AGE_KEYGEN_BIN, ou le PATH) : échoue, sans se sauter, s'il manque.
type Buckets = Map<string, Map<string, Buffer>>;

const fake = vi.hoisted(() => ({
  buckets: new Map() as Buckets,
  /** Compartiment dont le résumé annonce des fichiers de plus que ceux réellement copiés (une photo ajoutée pendant la copie). */
  extraAnnounced: new Map<string, number>(),
  failWith: null as string | null,
}));

vi.mock('../../scripts/backup/lib/exec.mjs', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../scripts/backup/lib/exec.mjs')>();
  const { mkdirSync: mkdir, readdirSync: readDir, readFileSync: readFile, statSync: stat, writeFileSync: write } = await import('node:fs');
  const { dirname: parent, join: joinPath } = await import('node:path');

  const walk = (root: string, relative = ''): string[] =>
    readDir(joinPath(root, relative)).flatMap((entry) => {
      const path = relative === '' ? entry : `${relative}/${entry}`;
      return stat(joinPath(root, path)).isDirectory() ? walk(root, path) : [path];
    });

  function simulatedAws(args: string[]) {
    const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' });
    if (fake.failWith) return { status: 1, stdout: '', stderr: fake.failWith };
    if (args[0] === '--version') return ok('aws-cli/2.0 (simulé)\n');
    if (args[0] === 's3api' && args[1] === 'list-buckets') return ok(JSON.stringify([...fake.buckets.keys()]));
    if (args[0] === 's3' && args[1] === 'ls') {
      const objects = fake.buckets.get(args[2]!.replace('s3://', ''));
      if (!objects) return { status: 1, stdout: '', stderr: 'NoSuchBucket' };
      const lines = [...objects].map(([key, bytes]) => `2026-12-11 01:00:00 ${String(bytes.length).padStart(10)} ${key}`);
      const extra = fake.extraAnnounced.get(args[2]!.replace('s3://', '')) ?? 0;
      const total = [...objects.values()].reduce((sum, bytes) => sum + bytes.length, 0);
      return ok(`${lines.join('\n')}\n\nTotal Objects: ${objects.size + extra}\n   Total Size: ${total + extra}\n`);
    }
    if (args[0] === 's3' && args[1] === 'sync') {
      if (args[2]!.startsWith('s3://')) {
        const objects = fake.buckets.get(args[2]!.replace('s3://', ''));
        if (!objects) return { status: 1, stdout: '', stderr: 'NoSuchBucket' };
        for (const [key, bytes] of objects) {
          mkdir(parent(joinPath(args[3]!, key)), { recursive: true });
          write(joinPath(args[3]!, key), bytes);
        }
        return ok();
      }
      const objects = fake.buckets.get(args[3]!.replace('s3://', ''));
      if (!objects) return { status: 1, stdout: '', stderr: 'NoSuchBucket' };
      for (const path of walk(args[2]!)) objects.set(path, readFile(joinPath(args[2]!, path)));
      return ok();
    }
    return { status: 2, stdout: '', stderr: 'commande simulée inconnue' };
  }

  return {
    ...original,
    execute: (command: string, args: string[], options?: { secrets?: (string | undefined)[] }) => {
      if (command !== 'aws-simule') return original.execute(command, args, options);
      const result = simulatedAws(args);
      // Comme le vrai « execute » : tout ce qui sort est expurgé des secrets déclarés.
      return { ...result, stdout: scrubSecrets(result.stdout, options?.secrets), stderr: scrubSecrets(result.stderr, options?.secrets) };
    },
  };
});

const runId = randomUUID().slice(0, 8);
const marker = `MARQUEUR-${runId}`;
const storage: StorageConfig = {
  endpoint: 'https://abcdefghijklmnopqrst.storage.supabase.co/storage/v1/s3',
  region: 'eu-west-1',
  accessKeyId: `identifiant-fictif-${runId}`,
  secretAccessKey: `secret-fictif-${runId}-abcdef0123456789`,
};
const target: StorageConfig = { ...storage, endpoint: 'https://zzzzzzzzzzzzzzzzzzzz.storage.supabase.co/storage/v1/s3' };
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** Contenu d'essai FIXE (le même à chaque appel pour un même nom) : la comparaison finale ne dépend pas du nombre de relectures. */
function content(label: string, size: number): Buffer {
  const block = createHash('sha256').update(`${runId}/${label}`).digest();
  return Buffer.concat(Array.from({ length: Math.ceil(size / block.length) }, () => block)).subarray(0, size);
}

let workDir: string;
let identityFile: string;
let recipient: string;
let backupFile: string;
let expected: Map<string, Buffer>;

function seed(): void {
  fake.buckets = new Map([
    ['restaurant-photos', new Map([['r1/facade.webp', Buffer.concat([Buffer.from(marker), content('facade', 2000)])]])],
    [
      'menu-photos',
      new Map([
        ['r1/plats/riz.webp', Buffer.concat([Buffer.from(marker), content('riz', 3000)])],
        ['r1/plats/crème brûlée.webp', content('creme', 1200)],
        ['r2/vide.webp', Buffer.alloc(0)],
      ]),
    ],
    ['ad-images', new Map()],
  ]);
  expected = new Map();
  for (const [bucket, objects] of fake.buckets) for (const [key, bytes] of objects) expected.set(`${bucket}/${key}`, bytes);
}

/** Cible vierge : mêmes compartiments, vides (ce que donnent les migrations). */
function emptyTarget(): void {
  fake.buckets = new Map([...fake.buckets.keys()].map((name) => [name, new Map()]));
}

beforeAll(() => {
  if (ageVersion() === null) {
    throw new Error(
      "L'outil « age » est introuvable : l'installer (https://age-encryption.org) ou renseigner AGE_BIN et AGE_KEYGEN_BIN. " +
        'En intégration continue : scripts/backup/install-age.sh.',
    );
  }
  process.env.AWS_BIN = 'aws-simule';
  workDir = mkdtempSync(join(tmpdir(), 'voiresto-photos-flow-'));
  identityFile = join(workDir, 'cle-privee-essai.txt');
  recipient = generateIdentity({ output: identityFile });
});

afterAll(() => {
  delete process.env.AWS_BIN;
  if (workDir) rmSync(workDir, { recursive: true, force: true });
});

beforeEach(() => {
  fake.failWith = null;
  fake.extraAnnounced = new Map();
});

describe('sauvegarde des photos', () => {
  it('chiffre tout, au nom de la sauvegarde de la base, sans rien de lisible, et ne laisse rien en clair', async () => {
    seed();
    const result = await createPhotosBackup({
      storage,
      recipient,
      outDir: join(workDir, 'sauvegardes'),
      likeFile: 'voiresto-20261211T014709Z.tar.age',
    });
    backupFile = result.file;
    const bytes = readFileSync(backupFile);

    expect(result.name).toBe('photos-20261211T014709Z.tar.age');
    expect(result).toMatchObject({ buckets: 3, files: 4, totalBytes: [...expected.values()].reduce((sum, b) => sum + b.length, 0) });
    expect(bytes.includes(Buffer.from(marker))).toBe(false);
    expect(bytes.includes(Buffer.from('riz.webp'))).toBe(false);
    expect(bytes.subarray(0, 21).toString('latin1')).toBe('age-encryption.org/v1');
    expect(readdirSync(join(workDir, 'sauvegardes'))).toEqual([result.name]);
  }, 120_000);

  it('échoue si le stockage annonce plus de fichiers que ceux copiés (photo ajoutée pendant la copie), sans rien laisser', async () => {
    seed();
    fake.extraAnnounced.set('menu-photos', 1);
    const out = join(workDir, 'incomplet');

    await expect(createPhotosBackup({ storage, recipient, outDir: out })).rejects.toThrow(/incomplète/);
    expect(readdirSync(out)).toEqual([]);
  }, 120_000);

  it('n’écrit jamais la clé secrète dans une erreur, même si le client la répète', async () => {
    seed();
    fake.failWith = `AccessDenied : clé ${storage.secretAccessKey} et ${storage.accessKeyId} refusées`;

    const error = await createPhotosBackup({ storage, recipient, outDir: join(workDir, 'refus') }).catch((caught: Error) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(storage.secretAccessKey);
    expect((error as Error).message).not.toContain(storage.accessKeyId);
  }, 120_000);

  it('refuse une clé privée donnée à la place de la clé publique', async () => {
    seed();
    await expect(
      createPhotosBackup({ storage, recipient: 'AGE-SECRET-KEY-1ABCDEF', outDir: join(workDir, 'privee') }),
    ).rejects.toThrow(/PRIVÉE/);
  });
});

describe('restauration des photos', () => {
  it('rend chaque fichier identique (y compris nom accentué, fichier vide) sur une cible vierge', async () => {
    emptyTarget();

    const result = await restorePhotos({ archive: backupFile, identityFile, storage: target, confirmRef: 'zzzzzzzzzzzzzzzzzzzz', workRoot: workDir });

    expect(result).toMatchObject({ kind: 'hosted', buckets: 3, files: 4 });
    for (const [id, bytes] of expected) {
      const [bucket, ...rest] = id.split('/');
      expect(sha(fake.buckets.get(bucket!)!.get(rest.join('/'))!), id).toBe(sha(bytes));
    }
    expect(fake.buckets.get('ad-images')!.size).toBe(0);
    expect(readdirSync(workDir).filter((name) => name.startsWith('voiresto-restauration-photos-'))).toEqual([]);
  }, 120_000);

  it('refuse une cible qui n’est pas vierge (un fichier en trop) et une cible sans tous les compartiments', async () => {
    emptyTarget();
    fake.buckets.get('menu-photos')!.set('intrus.webp', randomBytes(10));
    await expect(
      restorePhotos({ archive: backupFile, identityFile, storage: target, confirmRef: 'zzzzzzzzzzzzzzzzzzzz', workRoot: workDir }),
    ).rejects.toThrow(/Comptage différent/);

    fake.buckets = new Map([['menu-photos', new Map()]]);
    await expect(
      restorePhotos({ archive: backupFile, identityFile, storage: target, confirmRef: 'zzzzzzzzzzzzzzzzzzzz', workRoot: workDir }),
    ).rejects.toThrow(/compartiments/);
  }, 120_000);

  it('refuse la production sans autorisation et un projet hébergé sans confirmation, avant de lire l’archive', async () => {
    const production = { ...storage, endpoint: 'https://eutxftaxcrzyassmeufg.storage.supabase.co/storage/v1/s3' };
    await expect(
      restorePhotos({ archive: backupFile, identityFile, storage: production, confirmRef: 'eutxftaxcrzyassmeufg', workRoot: workDir }),
    ).rejects.toThrow(/PRODUCTION/);
    await expect(restorePhotos({ archive: backupFile, identityFile, storage: target, workRoot: workDir })).rejects.toThrow(/Confirmation/);
  });

  it('refuse une archive dont un fichier ne correspond pas à son manifeste (empreinte falsifiée)', async () => {
    seed();
    const forged = join(workDir, 'forgee');
    mkdirSync(join(forged, PHOTOS_DIR, 'menu-photos'), { recursive: true });
    writeFileSync(join(forged, PHOTOS_DIR, 'menu-photos', 'a.webp'), 'contenu réel');
    const files = await hashTree(join(forged, PHOTOS_DIR));
    files[0]!.sha256 = 'f'.repeat(64);
    writeFileSync(
      join(forged, PHOTOS_MANIFEST_FILE),
      JSON.stringify(buildPhotosManifest({ createdAt: new Date(), files, buckets: ['menu-photos'] })),
    );
    createPhotosArchive(forged);
    const archive = join(workDir, 'photos-20261211T020000Z.tar.age');
    encryptFile({ input: join(forged, 'archive.tar'), output: archive, recipient });
    emptyTarget();

    await expect(
      restorePhotos({ archive, identityFile, storage: target, confirmRef: 'zzzzzzzzzzzzzzzzzzzz', workRoot: workDir }),
    ).rejects.toThrow(/Archive altérée/);
    expect([...fake.buckets.get('menu-photos')!.keys()]).toEqual([]);
  }, 120_000);

  it('refuse une archive qui contient un fichier absent du manifeste', async () => {
    seed();
    const forged = join(workDir, 'forgee-bis');
    mkdirSync(join(forged, PHOTOS_DIR, 'menu-photos'), { recursive: true });
    writeFileSync(join(forged, PHOTOS_DIR, 'menu-photos', 'declare.webp'), 'a');
    writeFileSync(join(forged, PHOTOS_DIR, 'menu-photos', 'cache.webp'), 'b');
    const declared = (await hashTree(join(forged, PHOTOS_DIR))).filter((file: { path: string }) => file.path === 'declare.webp');
    writeFileSync(
      join(forged, PHOTOS_MANIFEST_FILE),
      JSON.stringify(buildPhotosManifest({ createdAt: new Date(), files: declared, buckets: ['menu-photos'] })),
    );
    createPhotosArchive(forged);
    const archive = join(workDir, 'photos-20261211T030000Z.tar.age');
    encryptFile({ input: join(forged, 'archive.tar'), output: archive, recipient });
    emptyTarget();

    await expect(
      restorePhotos({ archive, identityFile, storage: target, confirmRef: 'zzzzzzzzzzzzzzzzzzzz', workRoot: workDir }),
    ).rejects.toThrow(/Archive altérée/);
    expect(statSync(forged).isDirectory()).toBe(true);
    expect(dirname(forged)).toBe(workDir);
  }, 120_000);
});
