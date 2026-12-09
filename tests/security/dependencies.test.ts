import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error Script d'outillage en JavaScript, sans déclarations de types.
import { checkDependency, checkLockfile, publisherOf } from '../../scripts/verify-dependencies.mjs';
import { root } from './helpers';

// Dépendances (prompt 28). Le registre npm est interrogé par l'intégration continue (« npm run check:dependencies ») ;
// ici, sans réseau : les règles sur des données inventées, et le verrou réel du dépôt.

const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8')) as Record<string, never>;
const now = Date.parse('2026-12-05T12:00:00Z');

const packument = {
  time: { created: '2020-01-01T00:00:00Z', '1.0.0': '2026-01-01T00:00:00Z' },
  versions: { '1.0.0': { _npmUser: { name: 'mainteneur' }, dist: { integrity: 'sha512-vraie' } } },
};
const sound = {
  name: 'paquet',
  locked: { version: '1.0.0', integrity: 'sha512-vraie' },
  packument,
  downloads: 50_000,
  publishers: ['mainteneur'],
  now,
};

describe('contrôle d’une dépendance', () => {
  it('accepte un paquet connu, ancien, suivi, à la bonne empreinte', () => {
    expect(checkDependency(sound)).toEqual([]);
  });

  it.each([
    ['un nom absent du registre', { packument: null }, 'introuvable'],
    [
      'un paquet tout récent',
      { packument: { ...packument, time: { ...packument.time, created: '2026-11-20T00:00:00Z' } } },
      'paquet créé il y a moins de 90 jours',
    ],
    ['un paquet presque jamais téléchargé', { downloads: 12 }, 'téléchargements'],
    ['des téléchargements inconnus', { downloads: undefined }, 'téléchargements'],
    ['une version absente', { locked: { version: '9.9.9', integrity: 'x' } }, 'version absente'],
    [
      'une version publiée la veille',
      { packument: { ...packument, time: { ...packument.time, '1.0.0': '2026-12-04T00:00:00Z' } } },
      'publiée il y a moins de 7 jours',
    ],
    ['une empreinte différente', { locked: { version: '1.0.0', integrity: 'sha512-autre' } }, 'empreinte'],
    ['un nouvel éditeur', { publishers: ['autre'] }, 'éditeur non reconnu'],
  ])('refuse %s', (_label, change, message) => {
    expect(checkDependency({ ...sound, ...change }).join(' | ')).toContain(message);
  });

  it('nomme la publication de confiance plutôt que le compte technique', () => {
    expect(publisherOf({ _npmUser: { name: 'GitHub Actions', trustedPublisher: { id: 'github' } } })).toBe(
      'publication de confiance : github',
    );
    expect(publisherOf({})).toBeNull();
  });
});

describe('verrou des dépendances du dépôt', () => {
  const packageJson = read('package.json') as unknown as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };

  it('versions exactes, registre officiel et empreintes partout', () => {
    expect(checkLockfile(packageJson, read('package-lock.json'))).toEqual([]);
  });

  it('chaque dépendance directe a son éditeur enregistré, et rien de plus', () => {
    const declared = Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies }).sort();
    expect(Object.keys(read('scripts/dependency-publishers.json')).sort()).toEqual(declared);
  });

  it('signale une source étrangère, une empreinte absente et une version approximative', () => {
    const pkg = { dependencies: { a: '^1.0.0' }, devDependencies: {} };
    const lock = {
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { a: '^1.0.0' } },
        'node_modules/a': { resolved: 'git+ssh://exemple.test/a.git' },
        'node_modules/b': { resolved: 'https://registry.npmjs.org/b/-/b-1.0.0.tgz' },
      },
    };
    const errors = checkLockfile(pkg, lock).join(' | ');
    expect(errors).toContain('version non exacte');
    expect(errors).toContain('node_modules/a : ne vient pas du registre');
    expect(errors).toContain('node_modules/b : empreinte absente');
  });

  it('l’intégration continue contrôle les dépendances et leurs failles connues', () => {
    const workflow = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(workflow).toContain('npm run check:dependencies');
    expect(workflow).toContain('npm audit --audit-level=high');
  });
});
