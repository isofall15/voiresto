import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectEnvironment, ENV_FILES } from '../assert-safe-env.mjs';

const script = fileURLToPath(new URL('../assert-safe-env.mjs', import.meta.url));

const PRODUCTION = 'https://prodproject.supabase.co';
const LOCAL = 'http://127.0.0.1:54421';

let cwd: string;

beforeEach(() => {
  // Dossier vide : les fichiers .env du poste du développeur ne perturbent pas le test.
  cwd = mkdtempSync(join(tmpdir(), 'nearesto-guard-'));
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

/** Exécute le garde-fou comme le font les scripts npm, avec un environnement entièrement maîtrisé. */
function runGuard(env: Record<string, string>, argument?: string) {
  const result = spawnSync(
    process.execPath,
    ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script, ...(argument ? [argument] : [])],
    {
      cwd,
      encoding: 'utf8',
      // Seulement les variables du test (plus SystemRoot, requis par Node sous Windows).
      env: {
        ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
        ...env,
      } as NodeJS.ProcessEnv,
    },
  );
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('garde-fou d’environnement (scripts/assert-safe-env.mjs)', () => {
  it('réussit sans aucune variable', () => {
    const result = runGuard({});

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('aucune cible de production');
  });

  it('réussit avec Supabase local', () => {
    const result = runGuard({ APP_ENV: 'local', NEXT_PUBLIC_SUPABASE_URL: LOCAL });

    expect(result.status).toBe(0);
  });

  it('ARRÊTE les tests qui ciblent la base de production', () => {
    const result = runGuard({
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('ARRÊT');
    expect(result.stderr).toContain('production');
  });

  it('n’affiche jamais la valeur d’une variable, seulement des noms', () => {
    const result = runGuard({
      NEXT_PUBLIC_SUPABASE_URL: PRODUCTION,
      PRODUCTION_SUPABASE_URLS: PRODUCTION,
      DATABASE_URL: 'postgresql://postgres:motdepasse-secret@db.prodproject.supabase.co/postgres',
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('DATABASE_URL');
    expect(`${result.stdout}${result.stderr}`).not.toContain('motdepasse-secret');
    expect(`${result.stdout}${result.stderr}`).not.toContain('prodproject');
  });

  it('en contexte « test », arrête APP_ENV=production même avec une URL locale', () => {
    const result = runGuard({ APP_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: LOCAL }, 'test');

    expect(result.status).toBe(1);
  });

  it('en contexte « runtime », refuse NODE_ENV=production avec une URL locale hors APP_ENV=local', () => {
    const env = { NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: LOCAL };

    expect(runGuard(env, 'runtime').status).toBe(1);
    expect(runGuard({ ...env, APP_ENV: 'local' }, 'runtime').status).toBe(0);
  });

  it('refuse un contexte inconnu (code 2)', () => {
    expect(runGuard({}, 'production').status).toBe(2);
  });

  it('lit les fichiers .env du dossier courant', () => {
    writeFileSync(
      join(cwd, '.env.local'),
      `NEXT_PUBLIC_SUPABASE_URL=${PRODUCTION}\nPRODUCTION_SUPABASE_URLS=${PRODUCTION}\n`,
    );

    expect(runGuard({}).status).toBe(1);
  });

  it('donne priorité aux variables du processus sur les fichiers .env', () => {
    writeFileSync(
      join(cwd, '.env.local'),
      `NEXT_PUBLIC_SUPABASE_URL=${PRODUCTION}\nPRODUCTION_SUPABASE_URLS=${PRODUCTION}\n`,
    );

    const result = runGuard({ NEXT_PUBLIC_SUPABASE_URL: LOCAL });

    expect(result.status).toBe(0);
  });

  it('applique l’ordre de priorité des fichiers .env (test.local avant local avant .env)', () => {
    writeFileSync(join(cwd, '.env'), 'ORDRE=env\n');
    writeFileSync(join(cwd, '.env.test'), 'ORDRE=test\n');
    writeFileSync(join(cwd, '.env.local'), 'ORDRE=local\n');
    writeFileSync(join(cwd, '.env.test.local'), 'ORDRE=test.local\n');

    expect(ENV_FILES).toEqual(['.env.test.local', '.env.local', '.env.test', '.env']);
    expect(collectEnvironment(cwd, {}).ORDRE).toBe('test.local');
    expect(collectEnvironment(cwd, { ORDRE: 'processus' }).ORDRE).toBe('processus');
  });
});
