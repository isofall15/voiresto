import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inspectRepository, main } from '../check-repo-sync.mjs';

// Exigence NR-D05 (cahier, partie 16) : « Le dépôt GitHub est synchronisé ». Le contrôle est essayé sur de vrais dépôts
// temporaires : un dépôt distant « nu » et deux copies de travail.

let base: string;
let work: string;
let other: string;

const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Essai',
  GIT_AUTHOR_EMAIL: 'essai@exemple.test',
  GIT_COMMITTER_NAME: 'Essai',
  GIT_COMMITTER_EMAIL: 'essai@exemple.test',
};
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });

function write(cwd: string, path: string, content: string) {
  mkdirSync(dirname(join(cwd, path)), { recursive: true });
  writeFileSync(join(cwd, path), content);
}

function commit(cwd: string, path: string, content: string) {
  write(cwd, path, content);
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-m', `essai ${path}`);
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'sync-'));
  const remote = join(base, 'origin.git');
  work = join(base, 'poste');
  other = join(base, 'autre');
  git(base, 'init', '--bare', '--initial-branch=main', remote);
  git(base, 'clone', remote, work);
  commit(work, 'README.md', 'essai');
  commit(work, 'prompts/P1.md', 'demande');
  git(work, 'push', 'origin', 'main');
  git(base, 'clone', remote, other);
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('contrôle de synchronisation du dépôt', () => {
  it('poste à jour : synchronisé', () => {
    expect(inspectRepository(work)).toEqual({ synced: true, problems: [] });
    expect(main(work, () => {})).toBe(0);
  });

  it('un commit non envoyé : non synchronisé, puis synchronisé après l’envoi', () => {
    commit(work, 'a.txt', 'un');
    expect(inspectRepository(work).problems.join(' ')).toContain('diffère');
    expect(main(work, () => {})).toBe(1);
    git(work, 'push', 'origin', 'main');
    expect(inspectRepository(work).synced).toBe(true);
  });

  it('le dépôt distant a avancé ailleurs : non synchronisé', () => {
    commit(other, 'b.txt', 'deux');
    git(other, 'push', 'origin', 'main');
    expect(inspectRepository(work).synced).toBe(false);
  });

  it('un fichier modifié ou nouveau est cité', () => {
    write(work, 'README.md', 'changé');
    write(work, 'src/nouveau.ts', 'export {};');
    const { synced, problems } = inspectRepository(work);
    expect(synced).toBe(false);
    expect(problems.join(' ')).toContain('README.md');
    expect(problems.join(' ')).toContain('src/nouveau.ts');
  });

  it('les fichiers propres au poste (demandes de phase, réglages de l’outil) ne comptent pas', () => {
    write(work, 'prompts/P1.md', 'modifiée');
    write(work, 'prompts/P2.md', 'nouvelle');
    write(work, '.claude/launch.json', '{}');
    expect(inspectRepository(work)).toEqual({ synced: true, problems: [] });
  });

  it('branche absente du dépôt distant ou dossier qui n’est pas un dépôt : jamais déclaré synchronisé', () => {
    git(work, 'checkout', '-b', 'essai');
    expect(inspectRepository(work).problems.join(' ')).toContain('introuvable');
    // Sous le dossier temporaire, qui peut lui-même se trouver dans un dépôt (dossier personnel) : pas une racine.
    expect(inspectRepository(base)).toEqual({
      synced: false,
      problems: ['Ce dossier n’est pas la racine d’un dépôt Git avec au moins un commit.'],
    });
    expect(inspectRepository(join(work, 'prompts')).synced).toBe(false);
  });
});
