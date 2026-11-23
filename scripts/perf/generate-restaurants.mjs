#!/usr/bin/env node
/**
 * Génère un jeu de restaurants SYNTHÉTIQUES (un million par défaut) dans la base LOCALE pour mesurer la recherche de
 * proximité (prompt 16, docs/scalability.md).
 *
 * JAMAIS EXÉCUTÉ EN PRODUCTION : le script n'ouvre aucune connexion réseau ; il passe par `docker exec` dans le conteneur de la
 * base locale (scripts/perf/lib/local-database.mjs). Les restaurants créés portent le propriétaire synthétique
 * 00000000-0000-4000-8000-000000000f16 et un slug « perf-<numéro> » : `--clean` les retire tous. Les gâchettes de la base sont
 * suspendues pendant la génération (volume) : ces données ne respectent pas toutes les règles métier (voir generate-batch.sql).
 *
 * Chargement en MASSE : les index qui ne portent aucune contrainte (GiST de proximité, GIN de trigrammes, index de zone...) sont
 * retirés pendant le chargement puis recréés d'un seul coup, bien plus vite que de les maintenir ligne à ligne (méthode usuelle des
 * chargements massifs). Leur recréation est ensuite mesurée. Si le script s'interrompt, `--rebuild-indexes` n'est pas nécessaire :
 * le bloc `finally` les recrée ; en dernier recours, `npm run db:reset` remet la base locale à l'état des migrations.
 *
 * Usage :
 *   node scripts/perf/generate-restaurants.mjs [--count 1000000] [--batch 50000] [--cities 2000]
 *   node scripts/perf/generate-restaurants.mjs --clean
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDatabaseRunning, mustRunSql, root } from './lib/local-database.mjs';

export const PERF_OWNER_ID = '00000000-0000-4000-8000-000000000f16';

const OWNER_SQL = `
set session_replication_role = replica;
insert into auth.users (id, email) values ('${PERF_OWNER_ID}', 'perf-owner@exemple.test') on conflict (id) do nothing;
insert into public.profiles (id, full_name, email)
  values ('${PERF_OWNER_ID}', 'Propriétaire synthétique', 'perf-owner@exemple.test') on conflict (id) do nothing;
`;

const CLEAN_SQL = `
set session_replication_role = replica;
delete from public.restaurant_photos as p using public.restaurants as r
  where r.id = p.restaurant_id and r.owner_id = '${PERF_OWNER_ID}';
delete from public.subscriptions as s using public.restaurants as r
  where r.id = s.restaurant_id and r.owner_id = '${PERF_OWNER_ID}';
delete from public.restaurants where owner_id = '${PERF_OWNER_ID}';
delete from public.profiles where id = '${PERF_OWNER_ID}';
delete from auth.users where id = '${PERF_OWNER_ID}';
vacuum (analyze) public.restaurants;
vacuum (analyze) public.subscriptions;
vacuum (analyze) public.restaurant_photos;
`;

/** Valeur numérique d'une option (`--count 1000`) ; valeur par défaut si absente ; erreur si invalide. */
export function numberOption(argv, name, fallback) {
  const index = argv.indexOf(name);
  if (index === -1) return fallback;
  const value = Number(argv[index + 1]);
  if (!Number.isInteger(value) || value < 1) throw new Error(`Option ${name} invalide : entier positif attendu.`);
  return value;
}

/** Bornes (numéro de départ, numéro de fin) de chaque lot. */
export function batches(count, size) {
  const result = [];
  for (let first = 1; first <= count; first += size) result.push([first, Math.min(count, first + size - 1)]);
  return result;
}

/** Index sans contrainte des trois tables : nom et définition complète (instruction CREATE INDEX). */
const FREE_INDEXES_SQL = `
  select i.indexname || '|' || i.indexdef
  from pg_indexes as i
  where i.schemaname = 'public'
    and i.tablename in ('restaurants', 'subscriptions', 'restaurant_photos')
    and not exists (
      select 1 from pg_constraint as c
      where c.contype in ('p', 'u', 'x') and c.conindid = (quote_ident(i.schemaname) || '.' || quote_ident(i.indexname))::regclass
    )
  order by i.indexname
`;

/** Retire les index sans contrainte et renvoie leurs définitions, pour les recréer ensuite. */
export function dropFreeIndexes() {
  const lines = mustRunSql(FREE_INDEXES_SQL)
    .stdout.split(/\r?\n/)
    .filter((line) => line.includes('|'));
  const indexes = lines.map((line) => {
    const separator = line.indexOf('|');
    return { name: line.slice(0, separator), definition: line.slice(separator + 1) };
  });
  for (const { name } of indexes) mustRunSql(`drop index public."${name}"`);
  return indexes;
}

/** Recrée les index retirés (une mesure par index). */
export function recreateIndexes(indexes) {
  for (const { name, definition } of indexes) {
    const started = Date.now();
    mustRunSql(`set maintenance_work_mem = '192MB'; ${definition}`);
    console.log(`  index ${name} recréé en ${Math.round((Date.now() - started) / 1000)} s`);
  }
}

function count(sql) {
  return Number(mustRunSql(sql).stdout.trim());
}

export function main(argv = process.argv.slice(2)) {
  if (!isDatabaseRunning()) {
    console.error('La base locale ne tourne pas (npm run db:start).');
    return 1;
  }

  if (argv.includes('--clean')) {
    mustRunSql(CLEAN_SQL);
    console.log('Jeu synthétique retiré (restaurants, abonnements, photos, propriétaire).');
    return 0;
  }

  const total = numberOption(argv, '--count', 1_000_000);
  const size = numberOption(argv, '--batch', 50_000);
  const cities = numberOption(argv, '--cities', 2000);

  const existing = count(`select count(*) from public.restaurants where owner_id = '${PERF_OWNER_ID}'`);
  if (existing > 0) {
    console.error(`${existing} restaurants synthétiques existent déjà : lancez d'abord --clean.`);
    return 1;
  }

  const batchSql = readFileSync(join(root, 'scripts', 'perf', 'generate-batch.sql'), 'utf8');
  mustRunSql(OWNER_SQL);

  const started = Date.now();
  const indexes = dropFreeIndexes();
  console.log(`${indexes.length} index sans contrainte retirés le temps du chargement.`);
  try {
    for (const [first, last] of batches(total, size)) {
      mustRunSql(batchSql, { variables: { first, last, cities } });
      const seconds = Math.round((Date.now() - started) / 1000);
      console.log(`  ${last.toLocaleString('fr-FR')} / ${total.toLocaleString('fr-FR')} restaurants (${seconds} s)`);
    }
  } finally {
    recreateIndexes(indexes);
  }

  mustRunSql(`
    analyze public.restaurants;
    analyze public.subscriptions;
    analyze public.restaurant_photos;
  `);

  const eligible = count(`select count(*) from private.searchable_restaurants where slug like 'perf-%'`);
  console.log(`Terminé : ${total.toLocaleString('fr-FR')} restaurants créés, dont ${eligible.toLocaleString('fr-FR')} éligibles.`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
