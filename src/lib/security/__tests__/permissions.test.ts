import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PERMISSION_CODES } from '../permissions';

describe('PERMISSION_CODES : copie TypeScript du catalogue de la base', () => {
  const migration = readFileSync(
    join(process.cwd(), 'supabase', 'migrations', '20261119211500_permissions_catalog.sql'),
    'utf8',
  );
  const inDatabase = [...migration.matchAll(/^\s+\('([a-z]+:[a-z_]+)',/gm)].map(
    (match) => match[1]!,
  );

  it('lit bien le catalogue de la migration', () => {
    expect(inDatabase.length).toBe(25);
  });

  it('contient exactement les mêmes codes que la table permissions', () => {
    expect([...PERMISSION_CODES].sort()).toEqual([...inDatabase].sort());
  });

  it('n’a aucun doublon et respecte le format « ressource:opération »', () => {
    expect(new Set(PERMISSION_CODES).size).toBe(PERMISSION_CODES.length);
    for (const code of PERMISSION_CODES) expect(code).toMatch(/^[a-z]+:[a-z_]+$/);
  });
});
