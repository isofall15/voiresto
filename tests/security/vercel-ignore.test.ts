import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';
import { extractRelativeSpecifiers, findImportsIntoExcluded } from './vercel-imports';

/** Sortie de `git` découpée au caractère nul (chemins sûrs, même avec des accents ou des espaces). */
function git(...args: string[]): string[] {
  const result = spawnSync('git', [...args, '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} a échoué`);
  return result.stdout.split('\0').filter((path) => path !== '');
}

describe('fichiers retirés du build par .vercelignore', () => {
  it('aucun fichier gardé dans le build n’importe un fichier retiré (build Vercel du 01/12/2026)', () => {
    const tracked = git('ls-files');
    // Même syntaxe que .gitignore : Git sait donc dire quels fichiers suivis seraient retirés.
    const excluded = new Set(git('ls-files', '-c', '-i', '--exclude-from=.vercelignore'));

    expect(excluded.size, '.vercelignore doit retirer des fichiers (docs/, tests/…)').toBeGreaterThan(0);
    expect(
      findImportsIntoExcluded({
        tracked,
        excluded,
        read: (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : ''),
      }),
    ).toEqual([]);
  });
});

describe('détection des imports vers un fichier retiré', () => {
  it('lit les imports relatifs sous toutes leurs formes, et seulement ceux-là', () => {
    const source = [
      "import { a } from './a';",
      "export * from '../b/c';",
      "import './side-effect';",
      "const d = await import('./d');",
      "const e = require('./e.cjs');",
      "import react from 'react';",
      "import y from '@/lib/y';",
    ].join('\n');

    expect(extractRelativeSpecifiers(source).sort()).toEqual([
      '../b/c',
      './a',
      './d',
      './e.cjs',
      './side-effect',
    ]);
  });

  it('repère le cas réel : une configuration à la racine qui importe un fichier de tests/', () => {
    const files: Record<string, string> = {
      'playwright.config.ts': "import { SECRET } from './tests/e2e/helpers/secret';",
      'tests/e2e/helpers/secret.ts': 'export const SECRET = "essai";',
    };

    const problems = findImportsIntoExcluded({
      tracked: Object.keys(files),
      excluded: new Set(['tests/e2e/helpers/secret.ts']),
      read: (path) => files[path] ?? '',
    });

    expect(problems).toEqual([expect.stringContaining('playwright.config.ts importe')]);
  });

  it('accepte un fichier retiré qui importe un autre fichier retiré, et un import vers un fichier gardé', () => {
    const files: Record<string, string> = {
      'tests/e2e/a.spec.ts': "import { b } from './helpers/b';\nimport { c } from '../../src/lib/c';",
      'tests/e2e/helpers/b.ts': 'export const b = 1;',
      'src/lib/c.ts': 'export const c = 1;',
      'src/lib/d.ts': "import { c } from './c';",
    };

    const problems = findImportsIntoExcluded({
      tracked: Object.keys(files),
      excluded: new Set(['tests/e2e/a.spec.ts', 'tests/e2e/helpers/b.ts']),
      read: (path) => files[path] ?? '',
    });

    expect(problems).toEqual([]);
  });

  it('reconnaît un import sans extension, avec « .js » pour un fichier TypeScript, ou vers un index', () => {
    const files: Record<string, string> = {
      'src/a.ts': "import '../tests/x';\nimport '../tests/y.js';\nimport '../tests/dir';",
      'tests/x.ts': '',
      'tests/y.ts': '',
      'tests/dir/index.ts': '',
    };

    const problems = findImportsIntoExcluded({
      tracked: Object.keys(files),
      excluded: new Set(['tests/x.ts', 'tests/y.ts', 'tests/dir/index.ts']),
      read: (path) => files[path] ?? '',
    });

    expect(problems).toHaveLength(3);
  });
});
