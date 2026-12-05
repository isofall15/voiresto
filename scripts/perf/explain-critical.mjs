#!/usr/bin/env node
/**
 * Mesure les plans d'exécution des requêtes critiques (prompt 26) sur la base LOCALE : données synthétiques dans une
 * transaction annulée à la fin (explain-critical.sql), rien n'est gardé.
 *
 * JAMAIS EXÉCUTÉ EN PRODUCTION : aucune connexion réseau, uniquement `docker exec` dans le conteneur de la base locale.
 *
 *   node scripts/perf/explain-critical.mjs [--restaurants 100000] [--plans]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { numberOption } from './generate-restaurants.mjs';
import { isDatabaseRunning, root, runSql } from './lib/local-database.mjs';

const argv = process.argv.slice(2);
const restaurants = numberOption(argv, '--restaurants', 100_000);
if (!isDatabaseRunning()) {
  console.error('La base locale ne tourne pas : npm run db:start.');
  process.exit(1);
}

const result = runSql(readFileSync(join(root, 'scripts', 'perf', 'explain-critical.sql'), 'utf8'), {
  variables: { restaurants },
  quiet: false,
});
if (result.status !== 0) {
  console.error(result.stderr.trim());
  process.exit(result.status);
}

if (argv.includes('--plans')) {
  console.log(result.stdout);
} else {
  // Une ligne par requête : son nom et sa durée dans la base.
  let name = '';
  for (const line of result.stdout.split('\n')) {
    if (line.startsWith('=== ')) name = line.slice(4).trim();
    const time = /Execution Time: ([\d.]+) ms/.exec(line);
    if (time) console.log(`${time[1].padStart(10)} ms  ${name}`);
  }
}
