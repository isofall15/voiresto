import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

// Phase 31 : mises à jour automatiques des dépendances. Dependabot ouvre des demandes ; il ne fusionne rien et n'a accès à aucun
// secret. Les contrôles de la CI (existence des paquets, ancienneté, éditeur, audit) s'appliquent à chacune de ses demandes.
const config = readFileSync(join(root, '.github', 'dependabot.yml'), 'utf8');
const npmrc = readFileSync(join(root, '.npmrc'), 'utf8');

/** Bloc d'un écosystème : de son « package-ecosystem » au suivant. */
function ecosystem(name: string): string {
  const blocks = config.split(/^ {2}- package-ecosystem: /m).slice(1);
  const block = blocks.find((candidate) => candidate.startsWith(name));
  expect(block, `écosystème ${name}`).toBeDefined();
  return block ?? '';
}

describe('Dependabot : configuration', () => {
  it('est en version 2 et couvre les paquets npm ET les actions GitHub, à la racine', () => {
    expect(config).toMatch(/^version: 2$/m);
    for (const name of ['npm', 'github-actions']) {
      expect(ecosystem(name)).toMatch(/directory: \/$/m);
    }
  });

  it('passe chaque semaine, à une heure creuse (UTC)', () => {
    for (const name of ['npm', 'github-actions']) {
      const block = ecosystem(name);
      expect(block).toMatch(/interval: weekly/);
      expect(block).toMatch(/timezone: Etc\/UTC/);
    }
  });

  it('n’ouvre pas plus de cinq demandes à la fois pour npm, trois pour les actions', () => {
    expect(ecosystem('npm')).toMatch(/open-pull-requests-limit: [1-5]$/m);
    expect(ecosystem('github-actions')).toMatch(/open-pull-requests-limit: [1-3]$/m);
  });

  it('attend au moins autant que .npmrc avant de proposer une version (chaîne d’approvisionnement)', () => {
    const minimum = Number(/^min-release-age=(\d+)$/m.exec(npmrc)?.[1]);
    expect(minimum).toBeGreaterThanOrEqual(7);
    for (const name of ['npm', 'github-actions']) {
      const days = Number(/default-days: (\d+)/.exec(ecosystem(name))?.[1]);
      expect(days, name).toBeGreaterThanOrEqual(minimum);
    }
  });

  it('regroupe les mises à jour mineures et correctives, et laisse chaque version majeure à part', () => {
    const block = ecosystem('npm');
    expect(block).toMatch(/groups:/);
    expect(block).toMatch(/- minor\n\s+- patch/);
    expect(block).not.toMatch(/- major/);
  });

  it('ne fusionne rien tout seul et n’exécute aucun code externe ni registre privé', () => {
    expect(config).not.toMatch(/auto-?merge/i);
    expect(config).not.toMatch(/insecure-external-code-execution/);
    expect(config).not.toMatch(/registries:/);
    expect(config).not.toMatch(/ignore:/);
  });

  it('préfixe les messages de validation pour les reconnaître dans l’historique', () => {
    expect(ecosystem('npm')).toMatch(/prefix: 'chore\(deps\)'/);
    expect(ecosystem('github-actions')).toMatch(/prefix: 'chore\(ci\)'/);
  });
});
