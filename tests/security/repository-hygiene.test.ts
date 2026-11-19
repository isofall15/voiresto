import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

function git(...args: string[]) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' });
}

describe('secrets et fichiers d’environnement', () => {
  it('ignore .env et toutes ses variantes réelles', () => {
    for (const name of ['.env', '.env.local', '.env.production', '.env.development.local']) {
      // Code de sortie 0 : le fichier est ignoré par Git.
      expect(git('check-ignore', '-q', name).status, name).toBe(0);
    }
  });

  it('versionne .env.example (il ne doit pas être ignoré)', () => {
    // Code de sortie 1 : le fichier n'est pas ignoré.
    expect(git('check-ignore', '-q', '.env.example').status).toBe(1);
    expect(existsSync(join(root, '.env.example'))).toBe(true);
  });

  it("ne suit aucun fichier .env réel dans l'index de Git", () => {
    const result = git('ls-files');
    expect(result.status, result.stderr).toBe(0);

    const tracked = result.stdout
      .split(/\r?\n/)
      .filter((file) => /(^|\/)\.env(\..+)?$/.test(file) && !file.endsWith('.env.example'));
    expect(tracked).toEqual([]);
  });

  it('ne contient dans .env.example que des noms de variables, sans valeur', () => {
    const lines = readFileSync(join(root, '.env.example'), 'utf8').split(/\r?\n/);
    const assignments = lines.filter((line) => line.trim() !== '' && !line.startsWith('#'));

    expect(assignments.length).toBeGreaterThan(0);
    for (const line of assignments) {
      expect(line, line).toMatch(/^[A-Z][A-Z0-9_]*=$/);
    }
  });

  it('ignore les fichiers de clés et de certificats privés', () => {
    for (const name of ['cle.pem', 'serveur.key', 'id_rsa', 'supabase/.temp/projet']) {
      expect(git('check-ignore', '-q', name).status, name).toBe(0);
    }
  });
});

describe('dépendances', () => {
  const manifest = readFileSync(join(root, 'package.json'), 'utf8');

  it('ne contient pas react-scripts (réservé à Create React App)', () => {
    expect(manifest).not.toContain('react-scripts');

    const lockPath = join(root, 'package-lock.json');
    if (existsSync(lockPath)) {
      expect(readFileSync(lockPath, 'utf8')).not.toContain('react-scripts');
    }
  });

  it("n'utilise jamais --force ni --legacy-peer-deps pour contourner un conflit", () => {
    const candidates = ['package.json', '.npmrc'];
    const workflowsDir = join(root, '.github', 'workflows');
    if (existsSync(workflowsDir)) {
      candidates.push(
        ...readdirSync(workflowsDir).map((file) => join('.github', 'workflows', file)),
      );
    }

    for (const file of candidates) {
      const content = readFileSync(join(root, file), 'utf8');
      expect(content, file).not.toMatch(/--force\b/);
      expect(content, file).not.toMatch(/legacy-peer-deps/);
    }
  });
});
