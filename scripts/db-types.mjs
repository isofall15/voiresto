#!/usr/bin/env node
/**
 * Génère les types TypeScript de la base de données (src/lib/supabase/database.types.ts) à partir du schéma
 * de la base Supabase LOCALE (la pile doit tourner : « npm run db:start »).
 *
 *   node scripts/db-types.mjs           écrit le fichier (script npm « db:types »)
 *   node scripts/db-types.mjs --check   échoue si le fichier versionné n'est plus à jour avec la base locale
 *
 * Le fichier n'est écrit que si la génération réussit : un échec ne vide jamais un fichier existant (ce que
 * ferait une redirection « > » du shell). Schémas exposés : ceux de supabase/config.toml ([api] schemas).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { root, runSupabase } from './lib/supabase-cli.mjs';

const output = join(root, 'src', 'lib', 'supabase', 'database.types.ts');

const HEADER =
  '// Fichier GÉNÉRÉ par « npm run db:types » (CLI Supabase, base locale) : ne pas modifier à la main.\n' +
  "// Régénérer après chaque migration. « node scripts/db-types.mjs --check » vérifie qu'il est à jour.\n";

const result = runSupabase(['gen', 'types', 'typescript', '--schema', 'public'], { retries: 2 });

if (result.status !== 0 || !result.stdout.includes('export type Json')) {
  console.error(
    'Génération des types impossible : la pile Supabase locale est-elle démarrée (« npm run db:start ») ?\n' +
      result.stderr.trim(),
  );
  process.exit(1);
}

const generated = HEADER + result.stdout;

if (process.argv.includes('--check')) {
  const current = existsSync(output) ? readFileSync(output, 'utf8') : '';
  if (current !== generated) {
    console.error(
      "src/lib/supabase/database.types.ts n'est plus à jour : exécuter « npm run db:types ».",
    );
    process.exit(1);
  }
  console.log('Types de base de données à jour.');
} else {
  writeFileSync(output, generated, 'utf8');
  console.log('Types de base de données écrits : src/lib/supabase/database.types.ts');
}
