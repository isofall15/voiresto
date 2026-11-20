import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Le tableau des politiques RLS (docs/security.md, section 5.1) doit décrire EXACTEMENT les politiques créées par les
// migrations : nom, table, opération et rôles. Toute politique ajoutée, renommée ou retirée oblige à mettre le
// tableau à jour (revue de sécurité). Le test ne lit que des fichiers : aucune base n'est nécessaire.
const root = new URL('../../', import.meta.url);
const migrationsDir = new URL('supabase/migrations/', root);

type Policy = { table: string; operation: string; roles: string };

/** Politiques créées par les migrations (« create policy nom on table for opération to rôles »). */
function policiesFromMigrations(): Map<string, Policy> {
  const sql = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => readFileSync(new URL(file, migrationsDir), 'utf8'))
    .join('\n');
  const policies = new Map<string, Policy>();
  const pattern =
    /create policy (\w+)\s+on ([\w.]+)\s+for (select|insert|update|delete)\s+to ([\w, ]+?)\s+(?:using|with check)/gi;
  for (const match of sql.matchAll(pattern)) {
    policies.set(match[1]!, {
      table: match[2]!.replace(/^public\./, ''),
      operation: match[3]!.toLowerCase(),
      roles: match[4]!.replace(/\s+/g, ''),
    });
  }
  for (const dropped of sql.matchAll(/drop policy (?:if exists )?(\w+)/gi))
    policies.delete(dropped[1]!);
  return policies;
}

const OPERATIONS: Record<string, string> = {
  Lire: 'select',
  Créer: 'insert',
  Modifier: 'update',
  Supprimer: 'delete',
};

/** Politiques du tableau de la section 5.1 : « | `table` | Opération | rôles | règle | `politique` | ». */
function policiesFromDocumentation(): Map<string, Policy> {
  const doc = readFileSync(new URL('docs/security.md', root), 'utf8');
  const section = doc.slice(
    doc.indexOf('#### Politiques'),
    doc.indexOf('#### Privilèges de colonnes'),
  );
  const policies = new Map<string, Policy>();
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    // cellules : ['', table, opération, rôles, règle, politique, '']
    if (cells.length < 7 || !cells[5]?.startsWith('`')) continue;
    const operation = OPERATIONS[cells[2]!];
    if (!operation) continue;
    policies.set(cells[5]!.replaceAll('`', ''), {
      table: cells[1]!.replaceAll('`', ''),
      operation,
      roles: cells[3]!.replace(/\s+/g, ''),
    });
  }
  return policies;
}

const created = policiesFromMigrations();
const documented = policiesFromDocumentation();

describe('tableau des politiques : docs/security.md, section 5.1', () => {
  it('lit bien les politiques des migrations et du tableau (garde-fou de l’analyse)', () => {
    expect(created.size).toBeGreaterThanOrEqual(60);
    expect(documented.size).toBeGreaterThanOrEqual(60);
  });

  it('documente exactement les politiques créées par les migrations', () => {
    expect([...documented.keys()].sort()).toEqual([...created.keys()].sort());
  });

  it.each([...created.entries()])(
    'politique %s : table, opération et rôles identiques',
    (name, policy) => {
      expect(documented.get(name)).toEqual(policy);
    },
  );
});
