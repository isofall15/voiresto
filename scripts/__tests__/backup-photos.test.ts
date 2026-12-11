import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createPhotosArchive,
  extractPhotosArchive,
  isSafeArchiveMember,
  listPhotosArchive,
} from '../backup/lib/archive.mjs';
import {
  assertSafeBucketName,
  assertSafeObjectKey,
  assertUploadable,
  buildPhotosManifest,
  diffBuckets,
  hashTree,
  listBucketsArgs,
  parseBucketList,
  parsePhotosManifest,
  parseSummary,
  PHOTOS_DIR,
  PHOTOS_MANIFEST_FILE,
  storageEnv,
  summaryArgs,
  syncDownArgs,
  syncUpArgs,
  validateStorage,
} from '../backup/lib/photos.mjs';
import {
  backupFileName,
  parseBackupFileName,
  parsePhotosFileName,
  photosFileName,
  photosFileNameFor,
  releaseTagFor,
} from '../backup/lib/retention.mjs';
import { checkRestoreTarget, projectRefOf } from '../backup/lib/target-guard.mjs';

const REF = 'abcdefghijklmnopqrst';
const hosted = {
  endpoint: `https://${REF}.storage.supabase.co/storage/v1/s3`,
  region: 'eu-west-1',
  accessKeyId: 'cle-identifiant-fictive-0001',
  secretAccessKey: 'cle-secrete-fictive-0001-0001-0001',
};
const local = {
  endpoint: 'http://127.0.0.1:54421/storage/v1/s3',
  region: 'local',
  accessKeyId: 'identifiant-local-fictif',
  secretAccessKey: 'secret-local-fictif-0123456789',
};
const sha = 'a'.repeat(64);

describe('noms des fichiers de photos', () => {
  const date = new Date('2026-12-11T01:47:09Z');

  it('porte le même horodatage que la sauvegarde de la base, donc la même release et la même rotation', () => {
    const database = backupFileName(date);
    const photos = photosFileNameFor(database);

    expect(photos).toBe('photos-20261211T014709Z.tar.age');
    expect(photosFileName(date)).toBe(photos);
    expect(parsePhotosFileName(photos!)?.toISOString()).toBe(date.toISOString());
    expect(releaseTagFor(parsePhotosFileName(photos!)!)).toBe(releaseTagFor(parseBackupFileName(database)!));
  });

  it('ne confond jamais un fichier de photos avec une sauvegarde de la base (la rotation ne le prendrait pas pour une étiquette)', () => {
    expect(parseBackupFileName('photos-20261211T014709Z.tar.age')).toBeNull();
    expect(parsePhotosFileName('voiresto-20261211T014709Z.tar.age')).toBeNull();
  });

  it('refuse un nom invalide ou qui n’est pas une sauvegarde', () => {
    expect(photosFileNameFor('photos-20261211T014709Z.tar.age')).toBeNull();
    expect(photosFileNameFor('voiresto-20261311T014709Z.tar.age')).toBeNull();
    expect(photosFileNameFor('autre-chose.tar.age')).toBeNull();
    expect(parsePhotosFileName('photos-20261211T014709Z.zip')).toBeNull();
    expect(parsePhotosFileName('photos-hier.tar.age')).toBeNull();
  });
});

describe('chemins d’objets et noms de compartiments', () => {
  it.each(['a/b.webp', 'restaurant/photo 1.jpg', 'dossier/é à.png', '3f2a/menu/plat.webp', 'fichier.webp'])(
    'accepte « %s »',
    (key) => {
      expect(() => assertSafeObjectKey(key)).not.toThrow();
    },
  );

  it.each([
    ['', 'vide'],
    ['../secret', 'remonte d’un dossier'],
    ['a/../b', 'remonte d’un dossier au milieu'],
    ['/etc/passwd', 'absolu'],
    ['a\\b', 'barre oblique inverse'],
    ['a//b', 'segment vide'],
    ['a/./b', 'segment point'],
    ['dossier/', 'se termine par une barre'],
    ['a\u0000b', 'octet nul'],
    ['C:/windows', 'lettre de lecteur'],
  ])('refuse « %s » (%s)', (key) => {
    expect(() => assertSafeObjectKey(key)).toThrow();
  });

  it('valide les noms de compartiments', () => {
    for (const name of ['restaurant-photos', 'menu-photos', 'ad-images', 'a.b_c-1']) {
      expect(() => assertSafeBucketName(name)).not.toThrow();
    }
    for (const name of ['', '..', 'a/b', 'a b', '-début', '.']) {
      expect(() => assertSafeBucketName(name)).toThrow();
    }
  });

  it('valide un membre d’archive : seulement le manifeste ou « objects/ »', () => {
    expect(isSafeArchiveMember(PHOTOS_MANIFEST_FILE)).toBe(true);
    expect(isSafeArchiveMember(PHOTOS_DIR)).toBe(true);
    expect(isSafeArchiveMember(`${PHOTOS_DIR}/menu-photos/x/y.webp`)).toBe(true);
    expect(isSafeArchiveMember(`${PHOTOS_DIR}/menu-photos/`)).toBe(true);
    for (const name of ['../x', '/etc/passwd', 'autre.txt', `${PHOTOS_DIR}/../x`, `${PHOTOS_DIR}/a\\b`, 'objects2/x', `${PHOTOS_DIR}//x`]) {
      expect(isSafeArchiveMember(name), name).toBe(false);
    }
  });
});

describe('accès au stockage (client S3 du système)', () => {
  it('place les clés dans l’environnement, jamais dans les arguments, et désactive les sommes de contrôle non exigées', () => {
    const env = storageEnv(hosted);

    expect(env.AWS_ACCESS_KEY_ID).toBe(hosted.accessKeyId);
    expect(env.AWS_SECRET_ACCESS_KEY).toBe(hosted.secretAccessKey);
    expect(env.AWS_DEFAULT_REGION).toBe('eu-west-1');
    expect(env.AWS_REQUEST_CHECKSUM_CALCULATION).toBe('when_required');
    expect(env.AWS_RESPONSE_CHECKSUM_VALIDATION).toBe('when_required');
    expect(env.AWS_EC2_METADATA_DISABLED).toBe('true');

    const allArgs = [
      ...listBucketsArgs(hosted),
      ...syncDownArgs(hosted, 'menu-photos', '/tmp/objects/menu-photos'),
      ...syncUpArgs(hosted, '/tmp/objects/menu-photos', 'menu-photos'),
      ...summaryArgs(hosted, 'menu-photos'),
    ].join(' ');
    expect(allArgs).not.toContain(hosted.accessKeyId);
    expect(allArgs).not.toContain(hosted.secretAccessKey);
  });

  it('télécharge et envoie sans jamais supprimer de fichier (pas d’option « --delete »)', () => {
    const down = syncDownArgs(hosted, 'menu-photos', '/tmp/x');
    const up = syncUpArgs(hosted, '/tmp/x', 'menu-photos');

    expect(down).toEqual(expect.arrayContaining(['s3', 'sync', 's3://menu-photos', '/tmp/x', '--endpoint-url', hosted.endpoint, '--only-show-errors']));
    expect(up).toEqual(expect.arrayContaining(['s3', 'sync', '/tmp/x', 's3://menu-photos', '--endpoint-url', hosted.endpoint, '--only-show-errors']));
    expect(down).not.toContain('--delete');
    expect(up).not.toContain('--delete');
  });

  it('exige une adresse chiffrée (https) sauf pour la pile locale, et des clés présentes', () => {
    expect(() => validateStorage(hosted)).not.toThrow();
    expect(() => validateStorage(local)).not.toThrow();
    expect(() => validateStorage({ ...hosted, endpoint: `http://${REF}.storage.supabase.co/storage/v1/s3` })).toThrow(/https/);
    expect(() => validateStorage({ ...hosted, endpoint: 'pas une adresse' })).toThrow();
    expect(() => validateStorage({ ...hosted, region: '' })).toThrow(/région/i);
    expect(() => validateStorage({ ...hosted, accessKeyId: '' })).toThrow(/identifiant/i);
    expect(() => validateStorage({ ...hosted, secretAccessKey: '' })).toThrow(/clé secrète/i);
  });

  it('n’écrit jamais une clé dans un message d’erreur', () => {
    try {
      validateStorage({ ...hosted, endpoint: `http://${REF}.storage.supabase.co/x` });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      expect(message).not.toContain(hosted.secretAccessKey);
      expect(message).not.toContain(hosted.accessKeyId);
    }
  });

  it('lit la liste des compartiments et le résumé d’un compartiment', () => {
    expect(parseBucketList('["restaurant-photos","menu-photos","ad-images"]')).toEqual(['ad-images', 'menu-photos', 'restaurant-photos']);
    expect(parseBucketList('[]')).toEqual([]);
    expect(() => parseBucketList('["../x"]')).toThrow();
    expect(() => parseBucketList('pas du JSON')).toThrow();
    expect(() => parseBucketList('{"a":1}')).toThrow();

    expect(parseSummary('2026-12-10 10:00:00  100 a.webp\n\nTotal Objects: 3\n   Total Size: 4096\n')).toEqual({ files: 3, bytes: 4096 });
    expect(parseSummary('\nTotal Objects: 0\n   Total Size: 0\n')).toEqual({ files: 0, bytes: 0 });
    expect(() => parseSummary('rien d’utile')).toThrow();
  });
});

describe('taille du fichier chiffré', () => {
  it('accepte un fichier sous la limite de GitHub (2 Gio) et refuse, avec un message clair, un fichier au-dessus', () => {
    expect(() => assertUploadable(900 * 1024 * 1024)).not.toThrow();
    expect(() => assertUploadable(1.95 * 1024 ** 3)).toThrow(/2 Gio/);
  });
});

describe('manifeste des photos', () => {
  const files = [
    { bucket: 'menu-photos', path: 'r1/b.webp', bytes: 20, sha256: sha },
    { bucket: 'menu-photos', path: 'r1/a.webp', bytes: 10, sha256: sha },
    { bucket: 'ad-images', path: 'x.webp', bytes: 5, sha256: sha },
  ];

  it('totalise par compartiment, trie les fichiers et se relit à l’identique', () => {
    const manifest = buildPhotosManifest({ createdAt: new Date('2026-12-11T01:47:09Z'), files, source: { run: '1' }, buckets: ['ad-images', 'empty-bucket', 'menu-photos'] });

    expect(manifest.totalFiles).toBe(3);
    expect(manifest.totalBytes).toBe(35);
    expect(manifest.buckets).toEqual({
      'ad-images': { files: 1, bytes: 5 },
      'empty-bucket': { files: 0, bytes: 0 },
      'menu-photos': { files: 2, bytes: 30 },
    });
    expect(manifest.files.map((file: { path: string }) => file.path)).toEqual(['x.webp', 'r1/a.webp', 'r1/b.webp']);
    expect(parsePhotosManifest(JSON.stringify(manifest))).toEqual(manifest);
  });

  it('refuse un manifeste altéré', () => {
    const good = buildPhotosManifest({ createdAt: new Date(), files, source: {}, buckets: ['ad-images', 'menu-photos'] });
    const tamper = (change: (draft: Record<string, unknown>) => void) => {
      const draft = JSON.parse(JSON.stringify(good)) as Record<string, unknown>;
      change(draft);
      return JSON.stringify(draft);
    };

    expect(() => parsePhotosManifest('pas du JSON')).toThrow();
    expect(() => parsePhotosManifest(tamper((d) => (d.format = 99)))).toThrow(/format/i);
    expect(() => parsePhotosManifest(tamper((d) => ((d.files as { path: string }[])[0]!.path = '../evasion')))).toThrow();
    expect(() => parsePhotosManifest(tamper((d) => ((d.files as { sha256: string }[])[0]!.sha256 = 'zz')))).toThrow(/empreinte/i);
    expect(() => parsePhotosManifest(tamper((d) => (d.totalFiles = 99)))).toThrow(/total/i);
    expect(() => parsePhotosManifest(tamper((d) => ((d.buckets as Record<string, { files: number }>)['menu-photos']!.files = 9)))).toThrow(/compartiment/i);
    expect(() => parsePhotosManifest(tamper((d) => ((d.files as unknown[]).push((d.files as unknown[])[0]))))).toThrow(/doublon|double/i);
  });

  it('compare les comptages par compartiment et nomme ceux qui diffèrent', () => {
    const expected = { 'ad-images': { files: 1, bytes: 5 }, 'menu-photos': { files: 2, bytes: 30 } };

    expect(diffBuckets(expected, { 'ad-images': { files: 1, bytes: 5 }, 'menu-photos': { files: 2, bytes: 30 } })).toEqual([]);
    expect(diffBuckets(expected, { 'ad-images': { files: 1, bytes: 5 }, 'menu-photos': { files: 1, bytes: 10 } })).toEqual([
      { bucket: 'menu-photos', expected: { files: 2, bytes: 30 }, actual: { files: 1, bytes: 10 } },
    ]);
    expect(diffBuckets(expected, { 'ad-images': { files: 1, bytes: 5 } })).toEqual([
      { bucket: 'menu-photos', expected: { files: 2, bytes: 30 }, actual: null },
    ]);
  });
});

describe('archive des photos et arbre de fichiers', () => {
  let directory = '';
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'voiresto-photos-test-'));
  });
  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function tree(): void {
    mkdirSync(join(directory, PHOTOS_DIR, 'menu-photos', 'r1'), { recursive: true });
    mkdirSync(join(directory, PHOTOS_DIR, 'ad-images'), { recursive: true });
    writeFileSync(join(directory, PHOTOS_DIR, 'menu-photos', 'r1', 'a.webp'), 'contenu-a');
    writeFileSync(join(directory, PHOTOS_DIR, 'menu-photos', 'r1', 'b é.webp'), 'contenu-bb');
    writeFileSync(join(directory, PHOTOS_MANIFEST_FILE), '{}');
  }

  it('calcule taille et empreinte de chaque fichier, par compartiment et chemin relatif', async () => {
    tree();

    const files = await hashTree(join(directory, PHOTOS_DIR));

    expect(files.map((file: { bucket: string; path: string; bytes: number }) => `${file.bucket}/${file.path}:${file.bytes}`)).toEqual([
      'menu-photos/r1/a.webp:9',
      'menu-photos/r1/b é.webp:10',
    ]);
    expect(files.every((file: { sha256: string }) => /^[0-9a-f]{64}$/.test(file.sha256))).toBe(true);
  });

  it('crée une archive, la liste puis l’extrait sans rien perdre', async () => {
    tree();

    createPhotosArchive(directory);
    const members = listPhotosArchive(directory);
    expect(members).toContain(PHOTOS_MANIFEST_FILE);

    rmSync(join(directory, PHOTOS_DIR), { recursive: true, force: true });
    rmSync(join(directory, PHOTOS_MANIFEST_FILE));
    extractPhotosArchive(directory);
    expect((await hashTree(join(directory, PHOTOS_DIR))).length).toBe(2);
  });

  it('refuse une archive qui contient un fichier étranger', () => {
    tree();
    writeFileSync(join(directory, 'intrus.txt'), 'x');
    // Archive volontairement piégée : le manifeste, les objets ET un fichier hors « objects/ ».
    const made = spawnSync('tar', ['-cf', 'archive.tar', PHOTOS_MANIFEST_FILE, PHOTOS_DIR, 'intrus.txt'], { cwd: directory });
    expect(made.status).toBe(0);

    expect(() => listPhotosArchive(directory)).toThrow(/refusée/i);
  });

  it('refuse une archive sans manifeste', () => {
    tree();
    spawnSync('tar', ['-cf', 'archive.tar', PHOTOS_DIR], { cwd: directory });

    expect(() => listPhotosArchive(directory)).toThrow(/manifeste/i);
  });
});

describe('garde de la cible pour le stockage', () => {
  it('lit la référence du projet dans l’adresse du stockage et dans celle de l’API', () => {
    expect(projectRefOf(`https://${REF}.storage.supabase.co/storage/v1/s3`)).toBe(REF);
    expect(projectRefOf(`https://${REF}.supabase.co/storage/v1/s3`)).toBe(REF);
    expect(projectRefOf('https://exemple.test/storage/v1/s3')).toBeNull();
  });

  it('applique les mêmes règles qu’aux bases : confirmation de la référence, production refusée sans accord', () => {
    expect(checkRestoreTarget({ url: local.endpoint, env: {} }).ok).toBe(true);
    expect(checkRestoreTarget({ url: hosted.endpoint, env: {} }).ok).toBe(false);
    expect(checkRestoreTarget({ url: hosted.endpoint, confirmRef: REF, env: {} })).toMatchObject({ ok: true, kind: 'hosted', ref: REF });
    expect(checkRestoreTarget({ url: hosted.endpoint, confirmRef: 'autrereferenceabcdefg', env: {} }).ok).toBe(false);

    const production = 'https://eutxftaxcrzyassmeufg.storage.supabase.co/storage/v1/s3';
    expect(checkRestoreTarget({ url: production, confirmRef: 'eutxftaxcrzyassmeufg', env: {} }).ok).toBe(false);
    expect(checkRestoreTarget({ url: production, confirmRef: 'eutxftaxcrzyassmeufg', allowProduction: true, env: {} })).toMatchObject({
      ok: true,
      kind: 'production',
    });
  });
});
