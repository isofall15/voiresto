#!/usr/bin/env node
/**
 * Tests de base de données sur la pile Supabase LOCALE (script « npm run test:db »).
 *
 *   node scripts/test-db.mjs              recrée la base de zéro (« supabase db reset » : migrations puis données
 *                                         de départ), puis lance les tests pgTAP (« supabase test db »)
 *   node scripts/test-db.mjs --no-reset   lance les tests sur la base telle qu'elle est (itération rapide)
 *
 * Recréer la base à chaque exécution prouve la REPRODUCTIBILITÉ : les migrations et les seeds, rejoués depuis
 * zéro, produisent exactement ce que les tests attendent, sans erreur. Une erreur de connexion passagère
 * (base ou service qui redémarre, poste chargé) est rejouée jusqu'à deux fois ; un vrai échec ne l'est jamais.
 * Le code de sortie est celui de la première étape qui échoue.
 */
import { runSupabase } from './lib/supabase-cli.mjs';

function run(label, args) {
  console.log(`\n== ${label} ==`);
  const result = runSupabase(args, { retries: 2 });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  return result.status ?? 1;
}

if (!process.argv.includes('--no-reset')) {
  const status = run('Recréation de la base de zéro (supabase db reset)', ['db', 'reset']);
  if (status !== 0) process.exit(status);
}

process.exit(run('Tests pgTAP (supabase test db)', ['test', 'db']));
