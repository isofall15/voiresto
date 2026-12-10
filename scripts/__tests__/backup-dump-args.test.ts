import { describe, expect, it } from 'vitest';
import { DATA_SCHEMAS, EXCLUDED_TABLES, pgDumpArgs } from '../backup/lib/database.mjs';

// Export par « pg_dump » lancé directement dans Docker (phase 31). « supabase db dump » prend le rôle « postgres »
// (SET ROLE) avant d'exporter : un rôle en lecture seule ne le peut pas, et ne doit pas le pouvoir. L'essai sur la
// préproduction l'a montré (« permission denied to set role postgres »).
describe('arguments de pg_dump pour la sauvegarde', () => {
  it('exporte seulement les données (format COPY) des trois schémas, sans propriétaire ni droits', () => {
    const args = pgDumpArgs('data');
    expect(args).toContain('--data-only');
    expect(args).toContain('--no-owner');
    expect(args).toContain('--no-privileges');
    for (const schema of DATA_SCHEMAS) expect(args).toContain(`--schema=${schema}`);
    expect(args).not.toContain('--inserts');
    expect(args).not.toContain('--column-inserts');
  });

  it('met tous les identifiants entre guillemets : le comptage du manifeste lit « COPY "schéma"."table" »', () => {
    expect(pgDumpArgs('data')).toContain('--quote-all-identifiers');
  });

  it('exclut les données de chaque table exclue (sessions, jetons, tables techniques)', () => {
    const args = pgDumpArgs('data');
    for (const table of EXCLUDED_TABLES) expect(args).toContain(`--exclude-table-data=${table}`);
    expect(args).toContain('--exclude-table-data=auth.sessions');
    expect(args).toContain('--exclude-table-data=auth.refresh_tokens');
  });

  it('exporte la structure de « public » seulement pour l’information', () => {
    const args = pgDumpArgs('schema');
    expect(args).toContain('--schema-only');
    expect(args).toContain('--schema=public');
    expect(args).not.toContain('--schema=auth');
    expect(args).not.toContain('--data-only');
  });

  it('ne change jamais de rôle et n’exige aucun droit de super-utilisateur', () => {
    for (const kind of ['data', 'schema'] as const) {
      const args = pgDumpArgs(kind);
      expect(args.join(' ')).not.toMatch(/--role|--disable-triggers|SET ROLE/i);
    }
  });

  it('attend au plus une minute un verrou au lieu de bloquer la base', () => {
    expect(pgDumpArgs('data')).toContain('--lock-wait-timeout=60000');
  });

  it('refuse un type d’export inconnu', () => {
    expect(() => pgDumpArgs('autre' as never)).toThrow(/inconnu/i);
  });
});
