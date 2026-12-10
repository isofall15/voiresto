import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExecResult } from '../backup/lib/exec.mjs';
import { backupFileName, releaseTagFor } from '../backup/lib/retention.mjs';
import { listBackups, MAX_DELETIONS, publishBackup, rotateBackups, type GhRunner } from '../backup/publish.mjs';

const REPO = 'proprietaire/depot-prive';
const ok = (stdout = ''): ExecResult => ({ status: 0, stdout, stderr: '' });
const fail = (stderr: string): ExecResult => ({ status: 1, stdout: '', stderr });

let directory = '';
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'voiresto-publish-test-'));
});
afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

const date = new Date('2026-12-10T02:17:05Z');
const content = 'contenu chiffré fictif';
const sha = createHash('sha256').update(content).digest('hex');

function backupFile(): string {
  const file = join(directory, backupFileName(date));
  writeFileSync(file, content);
  return file;
}

/** Faux « gh » : enregistre les appels et répond selon la sous-commande. */
function fakeGh(options: { asset?: Record<string, unknown> | null; createFails?: boolean } = {}) {
  const calls: string[][] = [];
  const gh: GhRunner = (args) => {
    calls.push(args);
    if (args[0] === 'release' && args[1] === 'create') return options.createFails ? fail('HTTP 403') : ok();
    if (args[0] === 'api') {
      const asset = options.asset === undefined ? { name: backupFileName(date), size: Buffer.byteLength(content), digest: `sha256:${sha}` } : options.asset;
      return ok(JSON.stringify({ assets: asset === null ? [] : [asset] }));
    }
    if (args[0] === 'release' && args[1] === 'download') {
      writeFileSync(join(args[args.indexOf('--dir') + 1]!, backupFileName(date)), content);
      return ok();
    }
    return ok();
  };
  return { gh, calls };
}

describe('dépôt d’une sauvegarde', () => {
  it('crée la release avec le fichier, puis relit taille et empreinte chez GitHub', async () => {
    const { gh, calls } = fakeGh();

    const result = await publishBackup({ file: backupFile(), repo: REPO, gh, notes: 'Exécution 1' });

    expect(result).toEqual({ tag: releaseTagFor(date), bytes: Buffer.byteLength(content), sha256: sha });
    const create = calls.find((args) => args[1] === 'create')!;
    expect(create).toContain('--latest=false');
    expect(create[create.indexOf('--repo') + 1]).toBe(REPO);
    expect(create[create.indexOf('--notes') + 1]).toContain(sha);
  });

  it('retélécharge et hache le fichier quand GitHub ne fournit pas d’empreinte', async () => {
    const { gh, calls } = fakeGh({ asset: { name: backupFileName(date), size: Buffer.byteLength(content), digest: null } });

    await expect(publishBackup({ file: backupFile(), repo: REPO, gh })).resolves.toMatchObject({ sha256: sha });
    expect(calls.some((args) => args[1] === 'download')).toBe(true);
  });

  it.each([
    ['une empreinte différente', { size: Buffer.byteLength(content), digest: `sha256:${'0'.repeat(64)}` }, /empreinte/],
    ['une taille différente', { size: 3, digest: `sha256:${sha}` }, /taille/],
  ])('échoue quand GitHub a reçu %s', async (_name, asset, message) => {
    const { gh } = fakeGh({ asset: { name: backupFileName(date), ...asset } });

    await expect(publishBackup({ file: backupFile(), repo: REPO, gh })).rejects.toThrow(message);
  });

  it('échoue quand le fichier est absent de la release', async () => {
    const { gh } = fakeGh({ asset: null });

    await expect(publishBackup({ file: backupFile(), repo: REPO, gh })).rejects.toThrow(/absent/);
  });

  it('échoue, sans rien vérifier d’autre, quand la création est refusée', async () => {
    const { gh, calls } = fakeGh({ createFails: true });

    await expect(publishBackup({ file: backupFile(), repo: REPO, gh })).rejects.toThrow(/dépôt de la sauvegarde/);
    expect(calls.some((args) => args[0] === 'api')).toBe(false);
  });

  it.each([undefined, '', 'sans-barre', 'a/b/c', 'a b/c'])('refuse un dépôt invalide : %s', async (repo) => {
    await expect(publishBackup({ file: backupFile(), repo, gh: fakeGh().gh })).rejects.toThrow(/BACKUP_REPO/);
  });

  it('refuse un fichier qui n’a pas le nom d’une sauvegarde', async () => {
    const file = join(directory, 'autre.tar.age');
    writeFileSync(file, content);

    await expect(publishBackup({ file, repo: REPO, gh: fakeGh().gh })).rejects.toThrow(/Nom de fichier/);
  });
});

/** Faux « gh » pour la rotation : une liste de releases, et l'enregistrement des suppressions. */
function rotationGh(tags: string[]) {
  const deleted: string[] = [];
  const gh: GhRunner = (args) => {
    if (args[1] === 'list') return ok(JSON.stringify(tags.map((tagName) => ({ tagName }))));
    if (args[1] === 'delete') {
      deleted.push(args[2]!);
      return ok();
    }
    return fail('inattendu');
  };
  return { gh, deleted };
}

const tagOf = (iso: string) => releaseTagFor(new Date(iso));

describe('rotation des sauvegardes', () => {
  it('ne liste que les étiquettes de sauvegarde, jamais les autres releases', () => {
    const { gh } = rotationGh([tagOf('2026-12-10T02:00:00Z'), 'v1.0.0', 'backup-latest']);

    expect(listBackups({ repo: REPO, gh }).map((item) => item.id)).toEqual([tagOf('2026-12-10T02:00:00Z')]);
  });

  it('supprime ce que la politique écarte et laisse les autres releases tranquilles', () => {
    const old = tagOf('2026-12-10T01:00:00Z'); // même jour qu'une plus récente : à supprimer
    const recent = tagOf('2026-12-10T23:00:00Z');
    const { gh, deleted } = rotationGh([old, recent, 'v1.0.0']);

    const result = rotateBackups({ repo: REPO, gh });

    expect(deleted).toEqual([old]);
    expect(result).toEqual({ kept: 1, deleted: [old] });
  });

  it('ne supprime rien en simulation', () => {
    const { gh, deleted } = rotationGh([tagOf('2026-12-10T01:00:00Z'), tagOf('2026-12-10T23:00:00Z')]);

    expect(rotateBackups({ repo: REPO, gh, dryRun: true }).deleted).toHaveLength(1);
    expect(deleted).toEqual([]);
  });

  it('s’arrête sans rien supprimer quand trop de suppressions seraient demandées', () => {
    const tags = Array.from({ length: MAX_DELETIONS + 2 }, (_value, index) =>
      tagOf(`2026-12-10T${String(index).padStart(2, '0')}:00:00Z`),
    );
    tags.push(tagOf('2026-12-10T23:59:00Z'));
    const { gh, deleted } = rotationGh(tags);

    expect(() => rotateBackups({ repo: REPO, gh })).toThrow(/Rotation interrompue/);
    expect(deleted).toEqual([]);
  });

  it('remonte l’échec d’une suppression', () => {
    const gh: GhRunner = (args) =>
      args[1] === 'list'
        ? ok(JSON.stringify([tagOf('2026-12-10T01:00:00Z'), tagOf('2026-12-10T23:00:00Z')].map((tagName) => ({ tagName }))))
        : fail('HTTP 403');

    expect(() => rotateBackups({ repo: REPO, gh })).toThrow(/suppression/);
  });
});
