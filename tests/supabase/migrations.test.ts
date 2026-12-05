import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from '../security/helpers';
import { localSupabase } from './helpers';

// Exigence NR-D04 (cahier, partie 16) : « Les migrations de base de données sont reproductibles ».
//
// La base locale est reconstruite depuis zéro avant les contrôles (« npm run test:db » ; en intégration continue, « npm run
// db:start »). Ce test compare ce qui a été APPLIQUÉ à ce qui est dans le dépôt : même liste, même ordre, rien en trop, rien
// d'oublié. Une migration ajoutée à la main dans une base, ou un fichier mal nommé que la CLI ignore en silence, échoue ici.

localSupabase(); // refuse toute cible qui n'est pas la pile locale

const directory = join(root, 'supabase', 'migrations');
const files = readdirSync(directory)
  .filter((name) => name.endsWith('.sql'))
  .sort();

function appliedVersions(): string[] {
  const projectId = /^project_id\s*=\s*"([^"]+)"/m.exec(readFileSync(join(root, 'supabase', 'config.toml'), 'utf8'))?.[1];
  if (!projectId) throw new Error('project_id absent de supabase/config.toml.');
  const output = execFileSync(
    'docker',
    ['exec', `supabase_db_${projectId}`, 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1', '-c',
      'select version from supabase_migrations.schema_migrations order by version'],
    { encoding: 'utf8' },
  );
  return output.split('\n').map((line) => line.trim()).filter(Boolean);
}

describe('migrations : reproductibles depuis zéro', () => {
  it('chaque fichier est nommé « horodatage_nom.sql », avec un horodatage unique et un contenu', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
      expect(readFileSync(join(directory, file), 'utf8').trim().length, file).toBeGreaterThan(0);
    }
    const versions = files.map((file) => file.slice(0, 14));
    expect(new Set(versions).size).toBe(versions.length);
  });

  it('la base locale contient exactement les migrations du dépôt, ni plus ni moins', () => {
    expect(appliedVersions()).toEqual(files.map((file) => file.slice(0, 14)));
  });
});
