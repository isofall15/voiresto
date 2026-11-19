import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

// « next dev », « next build » et « next start » chargent tous next.config.ts : c'est là que la validation de
// l'environnement arrête le démarrage. Ce test garde ce branchement (son comportement est testé dans
// src/lib/env/__tests__) : le retirer ferait démarrer l'application avec un environnement invalide.
const config = readFileSync(join(root, 'next.config.ts'), 'utf8');

describe('validation de l’environnement au démarrage (next.config.ts)', () => {
  it('importe la validation depuis le schéma partagé', () => {
    expect(config).toMatch(
      /import \{[^}]*validateEnvironment[^}]*\} from '\.\/src\/lib\/env\/schema'/,
    );
  });

  it('valide process.env avant tout le reste de la configuration', () => {
    const validation = config.indexOf('validateEnvironment(process.env)');
    const plugin = config.indexOf('createNextIntlPlugin(');

    expect(validation).toBeGreaterThan(-1);
    expect(plugin).toBeGreaterThan(validation);
  });

  it('arrête le démarrage (code 1) en affichant le message, sans masquer une erreur inattendue', () => {
    expect(config).toContain('catch (error)');
    expect(config).toMatch(/if \(!\(error instanceof EnvValidationError\)\) throw error;/);
    expect(config).toContain('console.error(');
    expect(config).toContain('process.exit(1)');
  });
});
