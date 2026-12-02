import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Verrou entre PROCESSUS pour les tests de parcours qui lancent la vraie tâche planifiée.
 *
 * La tâche traite TOUS les abonnements échus de la base. Les tests s'exécutant à deux en parallèle (playwright.config.ts :
 * `fullyParallel`, deux processus, projets mobile et ordinateur), celle lancée par un test expirait le restaurant d'un autre,
 * qui vérifiait justement qu'un appel refusé ne change rien (échec constaté le 02/12/2026, reproduit en local). Un test qui
 * appelle la tâche, ou qui suppose qu'elle ne tourne pas, doit tenir ce verrou ; les autres tests restent parallèles.
 *
 * Principe : la création d'un dossier est atomique. Le dossier contient l'identifiant du processus détenteur, ce qui permet de
 * reprendre le verrou laissé par un processus arrêté brutalement. Usage réservé aux tests (deux processus au plus) : ce n'est
 * pas un verrou d'application.
 */
export const CRON_LOCK_DIR = path.join(tmpdir(), 'nearesto-e2e-cron.lock');

const OWNER_FILE = 'owner.json';

export type FileLockOptions = {
  /** Intervalle entre deux essais. */
  pollMs?: number;
  /** Attente maximale avant d'abandonner. */
  timeoutMs?: number;
  /** Âge au-delà duquel un verrou sans propriétaire lisible est considéré comme abandonné. */
  orphanGraceMs?: number;
};

type Owner = { pid: number; token: string };

async function readOwner(directory: string): Promise<Owner | undefined> {
  try {
    return JSON.parse(await readFile(path.join(directory, OWNER_FILE), 'utf8')) as Owner;
  } catch {
    return undefined;
  }
}

function isRunning(pid: number): boolean {
  try {
    // Signal 0 : aucun effet, vérifie seulement que le processus existe.
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function isAbandoned(directory: string, orphanGraceMs: number): Promise<boolean> {
  const owner = await readOwner(directory);
  if (owner) return !isRunning(owner.pid);
  try {
    return Date.now() - (await stat(directory)).mtimeMs > orphanGraceMs;
  } catch {
    // Libéré entre-temps : le prochain essai le prendra.
    return false;
  }
}

const remove = (directory: string) =>
  rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

/** Attend puis prend le verrou ; retourne la fonction qui le libère (sans effet s'il a changé de détenteur). */
export async function acquireFileLock(
  directory: string,
  { pollMs = 250, timeoutMs = 600_000, orphanGraceMs = 10_000 }: FileLockOptions = {},
): Promise<() => Promise<void>> {
  const token = randomUUID();
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    try {
      await mkdir(directory);
      await writeFile(
        path.join(directory, OWNER_FILE),
        JSON.stringify({ pid: process.pid, token }),
      );
      return async () => {
        if ((await readOwner(directory))?.token === token) await remove(directory);
      };
    } catch (error) {
      // EPERM et EACCES : sous Windows, un dossier en cours de suppression refuse un instant d'être recréé.
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(code)) throw error;
    }

    if (await isAbandoned(directory, orphanGraceMs)) {
      await remove(directory);
      continue;
    }
    if (Date.now() >= deadline) {
      throw new Error(`Impossible de prendre le verrou « ${directory} » en ${timeoutMs} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
