import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { acquireFileLock } from '../e2e/helpers/cron-lock';

// Verrou entre processus des tests de parcours qui lancent la VRAIE tâche planifiée. Défaut constaté le 02/12/2026 (intégration
// continue) puis reproduit en local : la tâche traite TOUS les abonnements échus de la base ; lancée par un test pendant qu'un
// autre vérifiait qu'un appel refusé « ne change rien », elle expirait le restaurant de cet autre test.

let root: string;
let lock: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'nearesto-verrou-'));
  lock = path.join(root, 'verrou');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Identifiant de processus qui n'existe pas (bien au-delà de ce que les systèmes attribuent). */
const DEAD_PID = 2_000_000_000;

describe('verrou des tests de la tâche planifiée', () => {
  it('un seul détenteur à la fois : le second attend la libération', async () => {
    const release = await acquireFileLock(lock, { pollMs: 10 });
    let second = false;
    const waiting = acquireFileLock(lock, { pollMs: 10 }).then((releaseSecond) => {
      second = true;
      return releaseSecond;
    });

    await pause(120);
    expect(second).toBe(false);

    await release();
    const releaseSecond = await waiting;
    expect(second).toBe(true);
    await releaseSecond();
    expect(await readdir(root)).toEqual([]);
  });

  it('reprend le verrou laissé par un processus disparu', async () => {
    await mkdir(lock);
    await writeFile(path.join(lock, 'owner.json'), JSON.stringify({ pid: DEAD_PID, token: 'x' }));

    const release = await acquireFileLock(lock, { pollMs: 10, timeoutMs: 2_000 });

    const owner = JSON.parse(await readFile(path.join(lock, 'owner.json'), 'utf8')) as {
      pid: number;
    };
    expect(owner.pid).toBe(process.pid);
    await release();
  });

  it('reprend un verrou resté sans propriétaire au-delà du délai de grâce, pas avant', async () => {
    await mkdir(lock);

    await expect(
      acquireFileLock(lock, { pollMs: 10, timeoutMs: 100, orphanGraceMs: 60_000 }),
    ).rejects.toThrow(/verrou/);

    const release = await acquireFileLock(lock, {
      pollMs: 10,
      timeoutMs: 2_000,
      orphanGraceMs: 50,
    });
    await release();
  });

  it('abandonne avec une erreur claire si le détenteur est toujours là', async () => {
    const release = await acquireFileLock(lock, { pollMs: 10 });
    await expect(acquireFileLock(lock, { pollMs: 10, timeoutMs: 100 })).rejects.toThrow(/verrou/);
    await release();
  });

  it('ne supprime jamais le verrou d’un autre détenteur', async () => {
    const release = await acquireFileLock(lock, { pollMs: 10 });
    await writeFile(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, token: 'x' }));

    await release();

    expect(await readdir(root)).toEqual(['verrou']);
  });

  it('tout test de parcours qui appelle la tâche planifiée prend le verrou', () => {
    const folder = path.resolve(__dirname, '../e2e');
    const callers = readdirSync(folder)
      .filter((name) => name.endsWith('.spec.ts'))
      .map((name) => ({ name, source: readFileSync(path.join(folder, name), 'utf8') }))
      .filter(({ source }) => source.includes('CRON_PATH'));

    expect(callers.map(({ name }) => name)).toContain('expiration.spec.ts');
    for (const { name, source } of callers) {
      expect(source, `${name} : importer le verrou`).toContain("from './helpers/cron-lock'");
      expect(source, `${name} : prendre le verrou pour chaque test`).toMatch(
        /acquireFileLock\(CRON_LOCK_DIR\)[\s\S]*auto: true/,
      );
    }
  });
});
