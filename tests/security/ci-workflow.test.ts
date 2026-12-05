import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateEnvironment } from '../../src/lib/env/schema';
import { root } from './helpers';

// L'intégration continue valide l'environnement comme l'application : le jeu de valeurs fictives du job de
// vérification doit rester valide, et ne jamais contenir de vraie valeur. Les jobs Supabase doivent rester actifs.
const workflow = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');

/** Contenu d'un job : du « nom: » du job jusqu'au job suivant (deux espaces d'indentation). */
function job(name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  expect(start, `job ${name}`).toBeGreaterThan(-1);
  const rest = workflow.slice(start + 1);
  const next = rest.slice(1).search(/^ {2}[a-z][\w-]*:\s*$/m);
  return next === -1 ? rest : rest.slice(0, next + 1);
}

/** Variables du bloc « env: » du job de vérification. */
function verifyEnvironment(): Record<string, string> {
  const block = /\n {4}env:\n((?: {6}[A-Z_]+: .+\n)+)/.exec(job('verify'));
  expect(block, 'bloc env du job verify').not.toBeNull();
  return Object.fromEntries(
    [...(block?.[1] ?? '').matchAll(/^ {6}([A-Z_]+): (.+)$/gm)].map((m) => [m[1]!, m[2]!.trim()]),
  );
}

describe('workflow CI : environnement du job de vérification', () => {
  it('fournit des variables que la validation de l’application accepte (même règles que le build)', () => {
    expect(() => validateEnvironment(verifyEnvironment(), 'test')).not.toThrow();
  });

  it('ne contient que des valeurs fictives pour les secrets (préfixe « ci-placeholder »)', () => {
    const env = verifyEnvironment();

    for (const name of [
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'UPSTASH_REDIS_REST_TOKEN',
      'CRON_SECRET',
      'SECURITY_HMAC_KEY',
    ]) {
      expect(env[name], name).toMatch(/^ci-placeholder/);
    }
    expect(env.UPSTASH_REDIS_REST_URL).toMatch(/\.invalid$/);
  });

  it('déclare l’environnement local avec une base locale (jamais la production)', () => {
    const env = verifyEnvironment();

    expect(env.APP_ENV).toBe('local');
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toMatch(/^http:\/\/127\.0\.0\.1:/);
  });
});

describe('workflow CI : étapes Supabase', () => {
  it('le job de base de données est actif, démarre Supabase local et lance pgTAP', () => {
    const database = job('database-tests');

    expect(database).not.toMatch(/if:\s*\$\{\{\s*false\s*\}\}/);
    expect(database).toContain('npm run db:start');
    expect(database).toContain('write-local-env.mjs --github-env');
    expect(database).toContain('npm run test:db');
    expect(database).toContain('npm run db:types:check');
    expect(database).toContain('npm run test:supabase');
  });

  it('le job de parcours est actif et démarre Supabase local', () => {
    const e2e = job('e2e-tests');

    expect(e2e).not.toMatch(/if:\s*\$\{\{\s*false\s*\}\}/);
    expect(e2e).toContain('npm run db:start');
    expect(e2e).toContain('npm run test:e2e');
  });

  it('le job de vérification analyse l’historique complet des secrets', () => {
    const verify = job('verify');

    expect(verify).toContain('fetch-depth: 0');
    expect(verify).toContain('npm run scan:secrets');
  });

  it('le job de vérification prouve que le projet compile : lint, types, tests puis build', () => {
    const verify = job('verify');
    const commands = [...verify.matchAll(/run: (npm .+)$/gm)].map((match) => match[1]!.trim());

    expect(commands).toEqual(
      expect.arrayContaining(['npm run lint', 'npm run typecheck', 'npm test', 'npm run build', 'npm run test:build-output']),
    );
    // Aucune étape ne peut échouer sans arrêter le job.
    expect(verify).not.toContain('continue-on-error');
  });

  it('garde des droits en lecture seule et des actions figées sur une empreinte de commit', () => {
    expect(workflow).toMatch(/permissions:\n {2}contents: read/);

    const actions = [...workflow.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action, action).toMatch(/@[0-9a-f]{40}$/);
  });
});
