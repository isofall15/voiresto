#!/usr/bin/env node
/**
 * Vérificateur de la base locale : « supabase db lint » (analyse des fonctions PL/pgSQL avec plpgsql_check) sur les
 * schémas public et private. Échoue au moindre avertissement : une fonction qui référence une colonne ou une table
 * inexistante, une variable inutilisée ou un risque de conversion est une erreur à corriger, jamais à ignorer.
 *
 *   node scripts/db-lint.mjs      script npm « db:lint » (la pile locale doit tourner : « npm run db:start »)
 *
 * Les contrôles de sécurité et de performance équivalents aux « advisors » de Supabase (RLS, politiques, vues,
 * index, fonctions exposées) sont des tests pgTAP : supabase/tests/database/23-advisors.test.sql.
 */
import { runSupabase } from './lib/supabase-cli.mjs';

const result = runSupabase(
  ['db', 'lint', '--schema', 'public,private', '--level', 'warning', '--fail-on', 'warning'],
  { retries: 2 },
);

const output = `${result.stdout}${result.stderr}`.trim();
if (output) console.log(output);

if (result.status !== 0) {
  console.error(
    'Vérificateur de la base : des avertissements ou erreurs sont à corriger (la pile Supabase locale est-elle démarrée ?).',
  );
  process.exit(1);
}
console.log('Vérificateur de la base : aucun avertissement.');
