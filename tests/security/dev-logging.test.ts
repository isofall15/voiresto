import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

// « next dev » affiche par défaut chaque appel d'action serveur AVEC ses arguments : adresse, mot de passe et code de double
// authentification apparaissaient dans la console du poste (constaté le 03/12/2026). Aucune donnée personnelle ni aucun secret
// ne va dans les journaux (CLAUDE.md, règle 5), journaux de développement compris.
const config = readFileSync(join(root, 'next.config.ts'), 'utf8');

describe('journaux du serveur de développement (next.config.ts)', () => {
  it('n’affiche pas les appels d’actions serveur, dont les arguments contiennent mots de passe et codes', () => {
    expect(config).toMatch(/logging:\s*\{[^}]*serverFunctions:\s*false[^}]*\}/);
  });
});
