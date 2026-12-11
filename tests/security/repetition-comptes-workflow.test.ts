import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

// Phase 32 : la validation finale rejoue chaque parcours de compte (inscription, connexion, mot de passe) au moins 20 fois,
// sans reprise, dans un workflow à part. Ce test garde ce workflow conforme aux règles de sécurité du dépôt et fidèle à son
// but : si quelqu'un baisse le nombre de répétitions, ajoute une reprise ou oublie un parcours, il échoue.
const workflow = readFileSync(join(root, '.github', 'workflows', 'repetition-comptes.yml'), 'utf8');

describe('workflow de répétition des parcours de compte (phase 32)', () => {
  it('garde des droits en lecture seule et des actions figées sur une empreinte de commit', () => {
    expect(workflow).toMatch(/permissions:\n {2}contents: read/);
    const actions = [...workflow.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]!);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action, action).toMatch(/@[0-9a-f]{40}$/);
  });

  it('ne confie aucun secret à GitHub et n’emploie aucun déclencheur à droits élevés', () => {
    expect(workflow).not.toMatch(/\$\{\{\s*secrets\./);
    expect(workflow).not.toContain('pull_request_target');
    expect(workflow).not.toContain('workflow_run');
  });

  it('ne cible que l’environnement local : démarre Supabase local et n’écrit aucune adresse hébergée', () => {
    expect(workflow).toContain('npm run db:start');
    expect(workflow).toContain('node scripts/write-local-env.mjs --github-env');
    expect(workflow).not.toMatch(/supabase\.co/);
    expect(workflow).not.toMatch(/voiresto\.com/);
    expect(workflow).not.toMatch(/vercel\.app/);
  });

  it('joue au moins 20 répétitions par défaut, sans aucune reprise', () => {
    const defaultValue = /default: '(\d+)'/.exec(workflow);
    expect(defaultValue, 'valeur par défaut des répétitions').not.toBeNull();
    expect(Number(defaultValue?.[1])).toBeGreaterThanOrEqual(20);
    expect(workflow).toContain("inputs.repetitions || '20'");
    expect(workflow).toContain('--retries=0');
    expect(workflow).toContain('--repeat-each="$REPETITIONS"');
  });

  it('lit le nombre de répétitions dans l’environnement et le contrôle (jamais collé dans la commande)', () => {
    expect(workflow).not.toMatch(/run:[^\n]*\$\{\{\s*inputs\./);
    expect(workflow).not.toMatch(/--repeat-each=\$\{\{/);
    expect(workflow).toContain('^[0-9]+$');
  });

  it('couvre inscription, connexion, mot de passe oublié et mot de passe modifié, sur téléphone et ordinateur', () => {
    expect(workflow).toContain('tests/e2e/auth-signup.spec.ts');
    expect(workflow).toContain('tests/e2e/auth-login.spec.ts');
    expect(workflow).toContain('tests/e2e/auth-password-reset.spec.ts');
    expect(workflow).toContain('tests/e2e/profile-password.spec.ts');
    expect(workflow).toContain('fail-fast: false');
  });

  // Constaté à la première exécution (11/12/2026) : avec un axe « projet » complété par des « include », GitHub fusionne les
  // groupes entre eux et seul le dernier tournait (2 tâches sur 6). Les six combinaisons sont donc écrites une à une, et ce
  // test les compte : trois groupes, chacun sur téléphone et sur ordinateur, sans doublon.
  it('écrit les six combinaisons (3 groupes x mobile et desktop), chacune avec ses fichiers de parcours', () => {
    const combos = [
      ...workflow.matchAll(
        /- \{\s*groupe:\s*([\w-]+),\s*projet:\s*(\w+),\s*fichiers:\s*'?([^}']+?)'?,?\s*\}/g,
      ),
    ].map((m) => ({ groupe: m[1]!, projet: m[2]!, fichiers: m[3]!.trim() }));
    expect(combos).toHaveLength(6);
    expect(new Set(combos.map((c) => `${c.groupe}/${c.projet}`)).size).toBe(6);
    expect(new Set(combos.map((c) => c.groupe))).toEqual(
      new Set(['inscription', 'connexion', 'mot-de-passe']),
    );
    expect(new Set(combos.map((c) => c.projet))).toEqual(new Set(['mobile', 'desktop']));
    const byGroup = (groupe: string) =>
      combos.filter((c) => c.groupe === groupe).map((c) => c.fichiers);
    for (const files of byGroup('inscription')) expect(files).toBe('tests/e2e/auth-signup.spec.ts');
    for (const files of byGroup('connexion')) expect(files).toBe('tests/e2e/auth-login.spec.ts');
    for (const files of byGroup('mot-de-passe'))
      expect(files).toBe(
        'tests/e2e/auth-password-reset.spec.ts tests/e2e/profile-password.spec.ts',
      );
    expect(workflow).not.toMatch(/matrix:\n\s+projet:/);
  });

  it('ne nomme que des fichiers de parcours qui existent', () => {
    const files = [...workflow.matchAll(/(tests\/e2e\/[\w-]+\.spec\.ts)/g)].map((m) => m[1]!);
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of new Set(files)) expect(existsSync(join(root, file)), file).toBe(true);
  });
});
