import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExecResult } from '../backup/lib/exec.mjs';
import { backupFileName, photosFileName, releaseTagFor } from '../backup/lib/retention.mjs';
import { attachPhotos, type GhRunner } from '../backup/publish.mjs';

const REPO = 'proprietaire/depot-prive';
const ok = (stdout = ''): ExecResult => ({ status: 0, stdout, stderr: '' });
const fail = (stderr: string): ExecResult => ({ status: 1, stdout: '', stderr });

let directory = '';
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'voiresto-photos-publish-test-'));
});
afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

const date = new Date('2026-12-11T01:47:09Z');
const content = 'photos chiffrées fictives';
const sha = createHash('sha256').update(content).digest('hex');
const databaseName = backupFileName(date);
const photosName = photosFileName(date);

function photosFile(): string {
  const file = join(directory, photosName);
  writeFileSync(file, content);
  return file;
}

/** Faux « gh » : la release de la base existe déjà ; on enregistre les appels. */
function fakeGh(options: { releaseExists?: boolean; uploadFails?: boolean; asset?: Record<string, unknown> | null } = {}) {
  const calls: string[][] = [];
  const gh: GhRunner = (args) => {
    calls.push(args);
    if (args[0] === 'release' && args[1] === 'upload') return options.uploadFails ? fail('HTTP 403') : ok();
    if (args[0] === 'api') {
      if (options.releaseExists === false) return fail('HTTP 404');
      const photos =
        options.asset === undefined ? { name: photosName, size: Buffer.byteLength(content), digest: `sha256:${sha}` } : options.asset;
      const assets: unknown[] = [{ name: databaseName, size: 1, digest: 'sha256:00' }];
      if (photos !== null) assets.push(photos);
      return ok(JSON.stringify({ assets }));
    }
    return ok();
  };
  return { gh, calls };
}

describe('ajout des photos à la release de la sauvegarde du même jour', () => {
  it('joint le fichier à la release de la base (même étiquette) puis relit taille et empreinte chez GitHub', async () => {
    const { gh, calls } = fakeGh();

    const result = await attachPhotos({ file: photosFile(), repo: REPO, gh });

    expect(result).toEqual({ tag: releaseTagFor(date), bytes: Buffer.byteLength(content), sha256: sha });
    const upload = calls.find((args) => args[1] === 'upload')!;
    expect(upload[2]).toBe(releaseTagFor(date));
    expect(upload).toContain(join(directory, photosName));
    expect(upload[upload.indexOf('--repo') + 1]).toBe(REPO);
    expect(upload).not.toContain('--clobber');
  });

  it('refuse un fichier qui n’est pas un fichier de photos', async () => {
    const file = join(directory, databaseName);
    writeFileSync(file, content);

    await expect(attachPhotos({ file, repo: REPO, gh: fakeGh().gh })).rejects.toThrow(/photos/i);
  });

  it('s’arrête si la release de la base n’existe pas (rien n’est créé à sa place)', async () => {
    const { gh, calls } = fakeGh({ releaseExists: false });

    await expect(attachPhotos({ file: photosFile(), repo: REPO, gh })).rejects.toThrow(/release/i);
    expect(calls.some((args) => args[1] === 'upload')).toBe(false);
    expect(calls.some((args) => args[1] === 'create')).toBe(false);
  });

  it('échoue si le dépôt refuse le fichier', async () => {
    await expect(attachPhotos({ file: photosFile(), repo: REPO, gh: fakeGh({ uploadFails: true }).gh })).rejects.toThrow(/dépôt/i);
  });

  it('échoue si le fichier est absent après le dépôt, ou si la taille ou l’empreinte diffèrent', async () => {
    await expect(attachPhotos({ file: photosFile(), repo: REPO, gh: fakeGh({ asset: null }).gh })).rejects.toThrow(/absent/i);
    await expect(
      attachPhotos({ file: photosFile(), repo: REPO, gh: fakeGh({ asset: { name: photosName, size: 3, digest: `sha256:${sha}` } }).gh }),
    ).rejects.toThrow(/taille/i);
    await expect(
      attachPhotos({
        file: photosFile(),
        repo: REPO,
        gh: fakeGh({ asset: { name: photosName, size: Buffer.byteLength(content), digest: `sha256:${'0'.repeat(64)}` } }).gh,
      }),
    ).rejects.toThrow(/empreinte/i);
  });
});
