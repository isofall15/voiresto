import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './helpers';

// Région des fonctions Vercel (phase 16, docs/scalability.md section 14.7). Sans réglage, les fonctions tournent à Washington (iad1) :
// chaque recherche ferait un aller-retour transatlantique vers la base de production (Irlande, eu-west-1), deux fois (la fonction SQL,
// puis la signature des miniatures). Les fonctions sont donc placées à Dublin, dans la même région que la base.
const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as Record<string, unknown>;

describe('vercel.json', () => {
  it('place les fonctions dans UNE seule région : Dublin (dub1), la région de la base de production (eu-west-1)', () => {
    expect(config.regions).toEqual(['dub1']);
  });

  it('ne contient que le schéma et les régions : aucune variable, aucun secret, aucune réécriture', () => {
    expect(Object.keys(config).sort()).toEqual(['$schema', 'regions']);
  });
});
