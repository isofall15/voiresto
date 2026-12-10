import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

// Sauvegarde chiffrée (phase 31). Ce workflow est le SEUL à recevoir des secrets de GitHub (exception documentée, docs/security.md
// section 17.2). Ces tests verrouillent ce qui la rend acceptable : déclencheurs fermés, droits minimaux, secrets limités aux étapes
// qui en ont besoin, jamais de code d'une autre branche ou d'un fork, binaire de chiffrement vérifié avant exécution.
const workflow = readFileSync(join(root, '.github', 'workflows', 'backup.yml'), 'utf8');
const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
const installAge = readFileSync(join(root, 'scripts', 'backup', 'install-age.sh'), 'utf8');
const gitignore = readFileSync(join(root, '.gitignore'), 'utf8');

/** Lignes du workflow sans les commentaires (les consignes écrites en commentaire ne comptent pas). */
const code = workflow
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .join('\n');

describe('workflow de sauvegarde : déclencheurs et droits', () => {
  it('ne se déclenche que par planification ou à la main', () => {
    const on = /\non:\n((?: {2}.*\n|\n)+)/.exec(code)?.[1] ?? '';
    const triggers = [...on.matchAll(/^ {2}([a-z_]+):/gm)].map((match) => match[1]);

    expect(triggers.sort()).toEqual(['schedule', 'workflow_dispatch']);
  });

  it('n’utilise jamais un déclencheur à droits élevés ni un événement issu d’un fork', () => {
    for (const forbidden of ['pull_request', 'pull_request_target', 'workflow_run', 'push:', 'issue_comment']) {
      expect(code, forbidden).not.toContain(forbidden);
    }
  });

  it('planifie une heure creuse, pas l’heure pile', () => {
    const cron = /cron: '(\d+) (\d+) \* \* \*'/.exec(code);

    expect(cron).not.toBeNull();
    expect(Number(cron![1])).not.toBe(0);
  });

  it('garde des droits en lecture seule', () => {
    expect(code).toMatch(/permissions:\n {2}contents: read\n/);
    expect(code).not.toMatch(/: write/);
  });

  it('n’agit que dans le dépôt d’origine et sur la branche main (jamais un fork, jamais une autre branche)', () => {
    expect(code).toContain("if: github.repository == 'isofall15/voiresto' && github.ref == 'refs/heads/main'");
  });

  it('ne se chevauche jamais et n’interrompt jamais une sauvegarde en cours', () => {
    expect(code).toMatch(/concurrency:\n {2}group: sauvegarde\n {2}cancel-in-progress: false/);
  });
});

describe('workflow de sauvegarde : secrets', () => {
  const references = [...code.matchAll(/\$\{\{\s*secrets\.([A-Z_]+)\s*\}\}/g)].map((match) => match[1]);

  it('ne reçoit que deux secrets, chacun limité à une fonction', () => {
    expect([...new Set(references)].sort()).toEqual(['BACKUP_DB_URL', 'BACKUP_REPO_TOKEN']);
    expect(references.filter((name) => name === 'BACKUP_DB_URL')).toHaveLength(1);
    expect(code).not.toContain('secrets: inherit');
    expect(code).not.toMatch(/\$\{\{\s*secrets\s*\}\}/);
  });

  it('ne donne aucun secret à tout le job : ils sont dans l’environnement des étapes seulement', () => {
    const beforeSteps = code.slice(0, code.indexOf('    steps:'));

    expect(beforeSteps).not.toContain('secrets.');
    expect(beforeSteps).not.toMatch(/\n {4}env:/);
  });

  it('lit la clé PUBLIQUE et le dépôt privé dans des variables, jamais dans des secrets', () => {
    expect(code).toContain('${{ vars.BACKUP_AGE_RECIPIENT }}');
    expect(code).toContain('${{ vars.BACKUP_REPO }}');
    expect(code).not.toMatch(/secrets\.[A-Z_]*(AGE|KEY|IDENTITY)/);
  });

  it('n’affiche jamais un secret (ni écho, ni trace d’exécution)', () => {
    expect(code).not.toMatch(/echo[^\n]*\$\{\{/);
    expect(code).not.toMatch(/set -[a-z]*x/);
    expect(code).not.toContain('printenv');
    expect(code).not.toMatch(/\benv\b\s*(\||$)/m);
  });

  it('ne laisse pas actions/checkout conserver le jeton du dépôt dans la configuration git', () => {
    expect(code).toContain('persist-credentials: false');
  });

  it('fige chaque action sur l’empreinte d’un commit', () => {
    const actions = [...code.matchAll(/uses:\s*(\S+)/g)].map((match) => match[1]!);

    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action, action).toMatch(/@[0-9a-f]{40}$/);
  });

  it('ne masque aucun échec', () => {
    expect(code).not.toContain('continue-on-error');
    expect(code).not.toMatch(/\|\| true/);
  });
});

describe('workflow de sauvegarde : déroulé', () => {
  it('exporte, dépose et vérifie, puis fait tourner la rotation, dans cet ordre', () => {
    const backup = code.indexOf('scripts/backup/backup.mjs');
    const publish = code.indexOf('scripts/backup/publish.mjs publish');
    const rotate = code.indexOf('scripts/backup/publish.mjs rotate');

    expect(backup).toBeGreaterThan(-1);
    expect(publish).toBeGreaterThan(backup);
    expect(rotate).toBeGreaterThan(publish);
  });

  it('installe age par le script figé avant de s’en servir', () => {
    expect(code.indexOf('bash scripts/backup/install-age.sh')).toBeGreaterThan(-1);
    expect(code.indexOf('bash scripts/backup/install-age.sh')).toBeLessThan(code.indexOf('scripts/backup/backup.mjs'));
  });

  it('installe les dépendances reproductiblement', () => {
    expect(code).toContain('run: npm ci');
  });
});

describe('installation figée de age', () => {
  it('fixe la version et l’empreinte SHA-256 de l’archive, et vérifie avant d’extraire', () => {
    expect(installAge).toMatch(/AGE_VERSION="\d+\.\d+\.\d+"/);
    expect(installAge).toMatch(/AGE_SHA256="[0-9a-f]{64}"/);
    expect(installAge.indexOf('sha256sum --check')).toBeGreaterThan(-1);
    expect(installAge.indexOf('sha256sum --check')).toBeLessThan(installAge.indexOf('tar -xzf'));
    expect(installAge).toContain('set -euo pipefail');
  });
});

describe('intégration continue : cycle sauvegarde → restauration', () => {
  it('joue le cycle complet en dernier dans le job de base de données, après avoir installé age', () => {
    const database = ci.slice(ci.indexOf('\n  database-tests:'), ci.indexOf('\n  e2e-tests:'));
    const supabase = database.indexOf('run: npm run test:supabase');
    const install = database.indexOf('bash scripts/backup/install-age.sh');
    const cycle = database.indexOf('run: npm run test:backup');

    expect(supabase).toBeGreaterThan(-1);
    expect(install).toBeGreaterThan(supabase);
    expect(cycle).toBeGreaterThan(install);
  });
});

describe('dépôt : aucune sauvegarde ni clé privée versionnables', () => {
  it.each(['*.age', '/sauvegardes/', 'cle-privee*', 'age-key*'])('.gitignore ignore « %s »', (pattern) => {
    expect(gitignore.split('\n')).toContain(pattern);
  });
});
