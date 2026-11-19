import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Le dictionnaire des données (docs/database.md, section 11) décrit chaque colonne de chaque table du schéma public.
// Ce test le garde synchronisé avec les types générés depuis la base (src/lib/supabase/database.types.ts, dont la
// fraîcheur est vérifiée par « npm run db:types:check ») : toute migration qui ajoute, renomme ou retire une table
// ou une colonne oblige à mettre le dictionnaire à jour. Il ne lit que des fichiers : aucune base n'est nécessaire.
const root = new URL('../../', import.meta.url);
const types = readFileSync(new URL('src/lib/supabase/database.types.ts', root), 'utf8');
const doc = readFileSync(new URL('docs/database.md', root), 'utf8');

/** Tables du schéma public et leurs colonnes, lues dans les types générés (bloc « Row » de chaque table). */
function tablesFromTypes(): Map<string, string[]> {
  // Le générateur écrit les tables à la suite, parfois sur la même ligne (« }, "table": { ») : pas d'ancrage de ligne.
  const publicTables = types.slice(types.indexOf('Tables: {'), types.indexOf('Views: {'));
  const tables = new Map<string, string[]>();
  for (const match of publicTables.matchAll(/"(\w+)": \{\s*\n\s+Row: \{\s*\n\s+(.+)\n/g)) {
    const columns = [...match[2]!.matchAll(/"(\w+)"\??: /g)].map((column) => column[1]!);
    tables.set(match[1]!, columns);
  }
  return tables;
}

/** Colonnes documentées par table : lignes « | `colonne` | … » sous chaque titre « #### `table` » de la section 11. */
function tablesFromDictionary(): Map<string, string[]> {
  const section = doc.slice(doc.indexOf('\n## 11.'));
  const tables = new Map<string, string[]>();
  for (const block of section.split(/^#### /m).slice(1)) {
    const name = /^`(\w+)`/.exec(block)?.[1];
    if (!name) continue;
    const columns = [...block.matchAll(/^\| `(\w+)` \|/gm)].map((row) => row[1]!);
    tables.set(name, columns);
  }
  return tables;
}

const fromTypes = tablesFromTypes();
const fromDictionary = tablesFromDictionary();

describe('dictionnaire des données : docs/database.md, section 11', () => {
  it('lit bien les tables des types générés (garde-fou de l’analyse)', () => {
    expect(fromTypes.size).toBeGreaterThanOrEqual(25);
    expect(fromTypes.get('restaurants')).toContain('is_publicly_visible');
  });

  it('documente exactement les mêmes tables que la base', () => {
    expect([...fromDictionary.keys()].sort()).toEqual([...fromTypes.keys()].sort());
  });

  it.each([...fromTypes.entries()])('table %s : mêmes colonnes que la base', (table, columns) => {
    expect((fromDictionary.get(table) ?? []).sort()).toEqual([...columns].sort());
  });

  it('chaque colonne a une description', () => {
    const emptyDescriptions = doc
      .slice(doc.indexOf('\n## 11.'))
      .split('\n')
      .filter((line) => /^\| `\w+` \|/.test(line))
      .filter((line) => {
        const cells = line.split('|').map((cell) => cell.trim());
        // cellules : ['', colonne, type, obligatoire, défaut, description, '']
        const description = cells[cells.length - 2];
        return !description || description === '?';
      });
    expect(emptyDescriptions).toEqual([]);
  });
});
