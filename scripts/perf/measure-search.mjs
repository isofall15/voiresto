#!/usr/bin/env node
/**
 * Mesure la recherche géographique sur le jeu synthétique d'un million de restaurants (prompt 16, docs/scalability.md, section 14).
 * Prérequis : `node scripts/perf/generate-restaurants.mjs` (base LOCALE seulement : aucune connexion réseau, voir lib/local-database.mjs).
 *
 * Deux mesures :
 *  1. LATENCE : chaque scénario est rejoué (200 fois pour la proximité, 50 pour les recherches plus lourdes) avec des points
 *     différents, avec les droits d'un VISITEUR (rôle « anon »). Médiane, 95e centile et maximum, en millisecondes, mesurés dans la
 *     base (sans le réseau ni l'application) ; la première exécution, à froid, est donnée à part.
 *  2. PLAN : le plan réel de la requête INTERNE des fonctions (module auto_explain, instructions imbriquées) est capturé avec
 *     EXPLAIN ANALYZE. Contrôles automatiques : la proximité parcourt l'index GiST partiel restaurants_location_visible_gist_idx
 *     (tri par l'opérateur de distance « <-> »), sans parcours séquentiel de la table des restaurants.
 *
 * Usage : node scripts/perf/measure-search.mjs [--runs 200] [--json] [--budget-ms 100] [--cold-budget-ms 500]
 * Code de sortie : 0 si tous les contrôles passent, 1 sinon.
 */
import { isDatabaseRunning, runSql } from './lib/local-database.mjs';
import { numberOption } from './generate-restaurants.mjs';

const PERF_OWNER_ID = '00000000-0000-4000-8000-000000000f16';

/** Médiane, 95e centile et maximum d'un tableau de durées (millisecondes), côté SQL. */
const stats = (array) => `
  (select percentile_cont(0.5) within group (order by x) from unnest(${array}) as x),
  (select percentile_cont(0.95) within group (order by x) from unnest(${array}) as x),
  (select max(x) from unnest(${array}) as x)`;

/** Prépare les points d'essai, les paramètres de zone et les droits de lecture du rôle visiteur. */
function setupSql(runs) {
  return `
    drop table if exists perf_points; drop table if exists perf_params;
    -- Points « de ville » : la position d'un restaurant existant (donc suivant la densité des villes) ; points « ruraux » : tirés au
    -- hasard dans le rectangle du continent, le plus souvent loin de toute ville.
    create temp table perf_points as
      select row_number() over () as n, 'city'::text as kind,
             round(r.latitude, 3)::double precision as lat, round(r.longitude, 3)::double precision as lng
      from public.restaurants as r
      where r.owner_id = '${PERF_OWNER_ID}'
        and r.slug in (select 'perf-' || (1 + (hashtext('p' || g) & 2147483647) % 1000000) from generate_series(1, ${runs}) as g);
    insert into perf_points
      select 100000 + g, 'rural', round((-34 + 71 * (hashtext('rlat' || g) & 2147483647)::numeric / 2147483647.0), 3)::double precision,
             round((-18 + 70 * (hashtext('rlon' || g) & 2147483647)::numeric / 2147483647.0), 3)::double precision
      from generate_series(1, ${runs}) as g;
    -- Paramètres de zone : le pays, la région et la ville les plus peuplés du jeu.
    create temp table perf_params as
      select (select country_id from public.restaurants where owner_id = '${PERF_OWNER_ID}' group by 1 order by count(*) desc limit 1) as country_id,
             (select region_id from public.restaurants where owner_id = '${PERF_OWNER_ID}' and region_id is not null group by 1 order by count(*) desc limit 1) as region_id,
             (select locality_id from public.restaurants where owner_id = '${PERF_OWNER_ID}' and locality_id is not null group by 1 order by count(*) desc limit 1) as locality_id;
    grant select on perf_points, perf_params to anon;
  `;
}

/** Un scénario : un nom et le corps d'une boucle qui remplit `ms` (durées en millisecondes). */
function scenario(name, runs, body, { prelude = '' } = {}) {
  return `
    do $$
    declare p record; t0 timestamptz; ms double precision[] := '{}'; ms_cold double precision[]; v_first double precision; q text; v_d double precision; v_id uuid; v_n integer;
            v_country uuid; v_region uuid; v_locality uuid;
    begin
      select country_id, region_id, locality_id into v_country, v_region, v_locality from perf_params;
      ${prelude}
      set local role anon;
      ${body}
      v_first := ms[1];
      ms_cold := ms;
      ms := '{}';
      ${body}
      reset role;
      raise notice 'RESULT|${name}|%|%|%|%|%|%|%|%', cardinality(ms), v_first, ${stats('ms_cold')}, ${stats('ms')};
    end $$;`;
}

const timed = (statement) => `
        t0 := clock_timestamp();
        ${statement}
        ms := ms || (extract(epoch from clock_timestamp() - t0) * 1000)::double precision;`;

/** Les scénarios de latence. */
function scenarios(runs) {
  const heavy = Math.max(10, Math.floor(runs / 4));
  const loop = (kind, count, statement) =>
    `for p in select lat, lng from perf_points where kind = '${kind}' order by n limit ${count} loop ${timed(statement)} end loop;`;
  const pages = (kind, count, page) => `
    for p in select lat, lng from perf_points where kind = '${kind}' order by n limit ${count} loop
      v_d := null; v_id := null;
      for v_n in 1..${page} loop
        t0 := clock_timestamp();
        select r.distance_m, r.id into v_d, v_id from public.search_nearby_restaurants(p.lat, p.lng, 10, v_d, v_id) as r order by r.distance_m desc, r.id desc limit 1;
        if v_n = ${page} then ms := ms || (extract(epoch from clock_timestamp() - t0) * 1000)::double precision; end if;
      end loop;
    end loop;`;

  return [
    scenario('proximite_ville_page1', runs, loop('city', runs, 'perform count(*) from public.search_nearby_restaurants(p.lat, p.lng);')),
    scenario('proximite_rurale_page1', runs, loop('rural', runs, 'perform count(*) from public.search_nearby_restaurants(p.lat, p.lng);')),
    scenario('proximite_ville_page2_curseur', runs, pages('city', runs, 2)),
    scenario('proximite_ville_page5_curseur', runs, pages('city', runs, 5)),
    // Recherche par nom : une zone ou une position sont exigées (un nom seul est refusé par la base).
    scenario('nom_rare_pays', heavy, `for v_n in 1..${heavy} loop ${timed(`perform count(*) from public.search_restaurants(p_query => 'mangue ' || (1000 + v_n * 997), p_country_id => v_country);`)} end loop;`),
    scenario('nom_courant_pays', heavy, `for v_n in 1..${heavy} loop ${timed(`perform count(*) from public.search_restaurants(p_query => (array['chez', 'baobab', 'café', 'délice', 'sahel'])[1 + v_n % 5], p_country_id => v_country);`)} end loop;`),
    scenario('nom_rare_avec_position', heavy, loop('city', heavy, `perform count(*) from public.search_restaurants(p_query => 'mangue 4242', p_latitude => p.lat, p_longitude => p.lng);`)),
    scenario('nom_courant_avec_position', heavy, loop('city', heavy, `perform count(*) from public.search_restaurants(p_query => 'baobab', p_latitude => p.lat, p_longitude => p.lng);`)),
    scenario('nom_courant_position_rurale', heavy, loop('rural', heavy, `perform count(*) from public.search_restaurants(p_query => 'chez', p_latitude => p.lat, p_longitude => p.lng);`)),
    scenario('pays_sans_position', heavy, `for v_n in 1..${heavy} loop ${timed('perform count(*) from public.search_restaurants(p_country_id => v_country);')} end loop;`),
    scenario('pays_avec_position', heavy, loop('city', heavy, 'perform count(*) from public.search_restaurants(p_country_id => v_country, p_latitude => p.lat, p_longitude => p.lng);')),
    scenario('region_avec_position', heavy, loop('city', heavy, 'perform count(*) from public.search_restaurants(p_area_id => v_region, p_latitude => p.lat, p_longitude => p.lng);')),
    scenario('region_sans_position', heavy, `for v_n in 1..${heavy} loop ${timed('perform count(*) from public.search_restaurants(p_area_id => v_region);')} end loop;`),
    scenario('region_et_quartier_sans_position', heavy, `for v_n in 1..${heavy} loop ${timed(`perform count(*) from public.search_restaurants(p_area_id => v_region, p_neighborhood => 'médina');`)} end loop;`),
  ];
}

/** Plans réels des requêtes internes (auto_explain), pour quelques appels représentatifs. */
const planCalls = (countryId) => [
  { name: 'proximite', index: 'restaurants_location_visible_gist_idx', sql: 'select count(*) from public.search_nearby_restaurants(14.693, -17.447)' },
  { name: 'proximite_rurale', index: 'restaurants_location_visible_gist_idx', sql: 'select count(*) from public.search_nearby_restaurants(-12.5, 31.2)' },
  {
    name: 'proximite_page_suivante',
    index: 'restaurants_location_visible_gist_idx',
    sql: `select count(*) from public.search_nearby_restaurants(14.693, -17.447, 10, 2500, md5('perf-restaurant-1')::uuid)`,
  },
  {
    name: 'nom_rare_pays',
    index: 'restaurants_name_search_trgm_idx',
    sql: `select count(*) from public.search_restaurants(p_query => 'mangue 1997', p_country_id => '${countryId}')`,
  },
  {
    name: 'nom_courant_avec_position',
    index: 'restaurants_location_visible_gist_idx',
    sql: `select count(*) from public.search_restaurants(p_query => 'baobab', p_latitude => 14.693, p_longitude => -17.447)`,
  },
];

function planSql(call) {
  return `
    load 'auto_explain';
    set auto_explain.log_min_duration = 0; set auto_explain.log_analyze = on; set auto_explain.log_buffers = on;
    set auto_explain.log_nested_statements = on; set auto_explain.log_format = 'text';
    set client_min_messages = log;
    set role anon;
    ${call.sql};
    ${call.sql};
    reset role;`;
}

/** Plan de la requête interne (celle qui lit private.searchable_restaurants), dernier passage (cache chaud). */
export function extractInnerPlan(stderr) {
  const blocks = stderr.split(/\nLOG:\s+duration:/).slice(1);
  const inner = blocks.filter((block) => block.includes('searchable_restaurants'));
  return inner.at(-1)?.trim() ?? null;
}

/** Contrôles du plan : index attendu utilisé, aucun parcours séquentiel de la table des restaurants. */
export function checkPlan(plan, expectedIndex) {
  const problems = [];
  if (!plan) return ['plan introuvable'];
  if (!plan.includes(expectedIndex)) problems.push(`l'index ${expectedIndex} n'est pas utilisé`);
  if (/Seq Scan on (public\.)?restaurants\b/.test(plan)) problems.push('parcours séquentiel de la table des restaurants');
  return problems;
}

const round = (value) => Math.round(Number(value) * 100) / 100;

export function main(argv = process.argv.slice(2)) {
  if (!isDatabaseRunning()) {
    console.error('La base locale ne tourne pas (npm run db:start).');
    return 1;
  }
  const runs = numberOption(argv, '--runs', 200);
  // Deux budgets pour la proximité : à chaud (régime établi, 100 ms au 95e centile) et à froid (pages absentes de la mémoire : dépend du
  // poste, borne large de 500 ms).
  const budget = numberOption(argv, '--budget-ms', 100);
  const coldBudget = numberOption(argv, '--cold-budget-ms', 500);

  const count = Number(runSql(`select count(*) from public.restaurants where owner_id = '${PERF_OWNER_ID}'`).stdout.trim());
  if (!(count >= 1_000_000)) {
    console.error(`Le jeu synthétique compte ${count} restaurants : générez-le d'abord (node scripts/perf/generate-restaurants.mjs).`);
    return 1;
  }

  // 1. Latence : une seule session de super-utilisateur local ; chaque scénario passe au rôle « anon ».
  const session = `${setupSql(runs)}\n${scenarios(runs).join('\n')}`;
  const timing = runSql(session, { user: 'supabase_admin', quiet: false });
  if (timing.status !== 0) {
    console.error(timing.stderr.trim());
    return 1;
  }
  const number = '([\\d.eE+-]+)';
  const notice = new RegExp(`RESULT\\|([a-z0-9_]+)\\|(\\d+)\\|${Array(7).fill(number).join('\\|')}`, 'g');
  const results = [...timing.stderr.matchAll(notice)].map((match) => ({
    scenario: match[1],
    runs: Number(match[2]),
    firstMs: round(match[3]),
    coldP50Ms: round(match[4]),
    coldP95Ms: round(match[5]),
    coldMaxMs: round(match[6]),
    warmP50Ms: round(match[7]),
    warmP95Ms: round(match[8]),
    warmMaxMs: round(match[9]),
  }));

  // 2. Plans.
  const countryId = runSql(`select country_id from public.restaurants where owner_id = '${PERF_OWNER_ID}' group by 1 order by count(*) desc limit 1`).stdout.trim();
  const plans = planCalls(countryId).map((call) => {
    const run = runSql(planSql(call), { user: 'supabase_admin', quiet: false });
    const plan = extractInnerPlan(run.stderr);
    return { name: call.name, expectedIndex: call.index, problems: checkPlan(plan, call.index), plan };
  });

  const failures = [];
  for (const result of results) {
    if (result.scenario.startsWith('proximite')) {
      if (result.warmP95Ms > budget) failures.push(`${result.scenario} : p95 à chaud ${result.warmP95Ms} ms au-dessus du budget de ${budget} ms`);
      if (result.coldP95Ms > coldBudget) failures.push(`${result.scenario} : p95 à froid ${result.coldP95Ms} ms au-dessus du budget de ${coldBudget} ms`);
    }
  }
  for (const plan of plans) for (const problem of plan.problems) failures.push(`plan « ${plan.name} » : ${problem}`);

  if (argv.includes('--json')) {
    console.log(JSON.stringify({ restaurants: count, runs, results, plans, failures }, null, 2));
  } else {
    console.log(`Jeu synthétique : ${count.toLocaleString('fr-FR')} restaurants ; ${runs} passages par scénario de proximité.\n`);
    console.log('Durées en millisecondes (dans la base, sans réseau) ; « froid » : points tous différents, « chaud » : mêmes points rejoués.');
    console.log('Scénario                          passages  1er appel | froid : méd.   p95    max | chaud : méd.   p95    max');
    const cell = (value, width) => String(value).padStart(width);
    for (const r of results) {
      console.log(
        `${r.scenario.padEnd(34)}${cell(r.runs, 6)}  ${cell(r.firstMs, 9)} | ${cell(r.coldP50Ms, 12)} ${cell(r.coldP95Ms, 6)} ${cell(r.coldMaxMs, 6)} | ${cell(r.warmP50Ms, 11)} ${cell(r.warmP95Ms, 6)} ${cell(r.warmMaxMs, 6)}`,
      );
    }
    for (const plan of plans) {
      console.log(`\n--- Plan « ${plan.name} » (index attendu : ${plan.expectedIndex}) : ${plan.problems.length === 0 ? 'conforme' : plan.problems.join(' ; ')}`);
      console.log(plan.plan ?? '(plan introuvable)');
    }
    console.log(failures.length === 0 ? '\nTous les contrôles passent.' : `\nÉCHECS :\n- ${failures.join('\n- ')}`);
  }
  return failures.length === 0 ? 0 : 1;
}

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
