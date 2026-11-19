import { describe, expect, it } from 'vitest';
import fr from './fr.json';

/** Rassemble toutes les chaînes d'un objet de messages (imbriqué). */
function collectStrings(value: unknown, path = ''): Array<{ path: string; text: string }> {
  if (typeof value === 'string') return [{ path, text: value }];
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) =>
      collectStrings(child, path ? `${path}.${key}` : key),
    );
  }
  return [];
}

describe('messages en français', () => {
  const strings = collectStrings(fr);

  it('contiennent au moins un texte', () => {
    expect(strings.length).toBeGreaterThan(0);
  });

  // CLAUDE.md, section 7 : espace insécable avant « : », « ; », « ? », « ! » et « » »,
  // et après « «  ». Une espace ordinaire à cet endroit est une faute de typographie.
  it('respectent la typographie française (espaces insécables)', () => {
    for (const { path, text } of strings) {
      expect(text, path).not.toMatch(/ [:;?!»]/);
      expect(text, path).not.toMatch(/« /);
    }
  });

  it("ne contiennent jamais la signature anglaise interdite dans l'interface", () => {
    for (const { path, text } of strings) {
      expect(text.toUpperCase(), path).not.toContain('RESTAURANT MAPS');
    }
  });
});
