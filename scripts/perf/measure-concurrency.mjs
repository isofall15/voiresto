#!/usr/bin/env node
/**
 * Mesure la recherche géographique SOUS CHARGE CONCURRENTE (prompt 16, docs/scalability.md, section 14.7).
 * Prérequis : `node scripts/perf/generate-restaurants.mjs` (un million de restaurants, base LOCALE seulement : aucune connexion réseau,
 * voir lib/local-database.mjs ; `pgbench` est lancé DANS le conteneur de la base par `docker exec`).
 *
 * Principe : N clients simultanés (pgbench) rejouent, pendant une durée fixe, un mélange de requêtes qui reproduit ce que fait l'API
 * (PostgREST) : chaque requête est une transaction « set local role anon » puis l'appel de la fonction de recherche, avec les droits d'un
 * VISITEUR, en protocole préparé. Le point de départ est la position d'un restaurant existant (donc suivant la densité des villes).
 *
 *   - 80 % proximité, première page (search_nearby_restaurants) : le cas courant, de loin ;
 *   - 10 % nom courant autour d'une position (search_restaurants, « baobab » : le cas le plus lourd avec position) ;
 *   - 10 % zone sans position, ordre alphabétique (search_restaurants, région).
 *
 * Résultat par nombre de clients : débit (transactions par seconde), puis médiane, 95e et 99e centiles et maximum de la latence d'une
 * transaction, en millisecondes, pour l'ensemble et par type de requête (journal de pgbench, `-l`). La latence mesurée comprend la
 * recherche de la position d'essai et les ordres de gestion de la transaction (quelques dixièmes de milliseconde au total).
 * Attention : pgbench et la base partagent les mêmes processeurs du poste (conteneur local de 3,7 Go) : le débit mesuré est donc une
 * borne basse de ce que ferait une base seule sur la même machine.
 *
 * Usage : node scripts/perf/measure-concurrency.mjs [--clients 1,4,8,16,32,64] [--seconds 30] [--warmup 15] [--points 2000] [--zones 60] [--proximity-only] [--json]
 * `--points` : nombre de positions d'essai distinctes tirées (20 000 au plus) ; `--zones` : nombre de positions dont la région sert à la recherche par zone.
 * Régime « mémoire » (limité par le processeur) : `--points 50 --zones 3`. Dès que le jeu de travail dépasse la mémoire du poste
 * (2 000 positions sur un portable de 7,7 Go), la mesure devient celle du disque : voir docs/scalability.md, section 14.7.
 * Code de sortie : 0 si aucune transaction n'a échoué, 1 sinon.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PERF_OWNER_ID, numberOption } from './generate-restaurants.mjs';
import { execInContainer, isDatabaseRunning, mustRunSql, runSql } from './lib/local-database.mjs';

/** Nombre de positions d'essai tirées parmi les restaurants synthétiques (assez pour que le cache ne joue pas). */
const POINT_COUNT = 20_000;
/** Préfixe des fichiers (scripts pgbench et journaux) dans le conteneur. Les chemins sont fixes : aucune valeur externe n'y entre. */
const WORK = '/tmp/nearesto_pgbench';

/** Les trois types de requêtes, dans l'ordre des numéros de script du journal de pgbench, avec leur poids. */
export const WORKLOAD = [
  {
    name: 'proximite',
    weight: 8,
    sql: `\\set n random(1, :points)
select lat, lng from public.perf_conc_points where n = :n \\gset
begin;
set local role anon;
select count(*) from public.search_nearby_restaurants(:lat::double precision, :lng::double precision);
commit;
`,
  },
  {
    name: 'nom_avec_position',
    weight: 1,
    sql: `\\set n random(1, :points)
select lat, lng from public.perf_conc_points where n = :n \\gset
begin;
set local role anon;
select count(*) from public.search_restaurants(p_query => 'baobab', p_latitude => :lat::double precision, p_longitude => :lng::double precision);
commit;
`,
  },
  {
    name: 'zone_ordre_alphabetique',
    weight: 1,
    sql: `\\set n random(1, :zones)
select region::text as region from public.perf_conc_points where n = :n \\gset
begin;
set local role anon;
select count(*) from public.search_restaurants(p_area_id => :region::uuid);
commit;
`,
  },
];

/** Centile (interpolation linéaire, comme percentile_cont de PostgreSQL) d'un tableau TRIÉ de nombres. */
export function percentile(sorted, fraction) {
  if (sorted.length === 0) return Number.NaN;
  const position = (sorted.length - 1) * fraction;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

/** Médiane, 95e et 99e centiles et maximum (millisecondes) d'une liste de durées. */
export function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const round = (value) => Math.round(value * 100) / 100;
  return {
    count: sorted.length,
    p50: round(percentile(sorted, 0.5)),
    p95: round(percentile(sorted, 0.95)),
    p99: round(percentile(sorted, 0.99)),
    max: round(sorted.at(-1) ?? Number.NaN),
  };
}

/**
 * Lit le journal de pgbench (`-l`) : une ligne par transaction, « client transaction durée_µs script époque µs ».
 * Retourne les durées en millisecondes, rangées par numéro de script ; les lignes mal formées sont ignorées.
 */
export function parseLog(text) {
  const byScript = new Map();
  for (const line of text.split('\n')) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 4) continue;
    const micros = Number(fields[2]);
    const script = Number(fields[3]);
    if (!Number.isFinite(micros) || !Number.isInteger(script) || micros < 0) continue;
    if (!byScript.has(script)) byScript.set(script, []);
    byScript.get(script).push(micros / 1000);
  }
  return byScript;
}

/** Extrait le débit et le nombre d'échecs du résumé affiché par pgbench. */
export function parseSummary(stdout) {
  const tps = /tps = ([\d.]+) \(without initial connection time\)/.exec(stdout);
  const failed = /number of failed transactions: (\d+)/.exec(stdout);
  return { tps: tps ? Number(tps[1]) : Number.NaN, failed: failed ? Number(failed[1]) : 0 };
}

/** Liste de nombres de clients (« 1,4,8 ») : entiers entre 1 et 90 (la base locale accepte 100 connexions). */
export function clientsOption(argv, fallback = [1, 4, 8, 16, 32, 64]) {
  const index = argv.indexOf('--clients');
  if (index === -1) return fallback;
  const list = String(argv[index + 1] ?? '')
    .split(',')
    .map(Number);
  if (list.length === 0 || list.some((value) => !Number.isInteger(value) || value < 1 || value > 90)) {
    throw new Error('Option --clients invalide : liste d\'entiers entre 1 et 90 (exemple : 1,4,8).');
  }
  return list;
}

/** Mélange mesuré : tout le mélange, ou la seule proximité avec `--proximity-only` (le cas dominant, sans les requêtes lourdes). */
export function workloadOption(argv) {
  return argv.includes('--proximity-only') ? [WORKLOAD[0]] : WORKLOAD;
}

/** Positions d'essai : la position et la région de restaurants synthétiques pris au hasard (déterministe). */
const SETUP_SQL = `
  drop table if exists public.perf_conc_points;
  create unlogged table public.perf_conc_points as
    select row_number() over (order by r.slug) as n,
           round(r.latitude, 3)::double precision as lat, round(r.longitude, 3)::double precision as lng, r.region_id as region
    from public.restaurants as r
    where r.owner_id = '${PERF_OWNER_ID}' and r.region_id is not null
      and r.slug in (select 'perf-' || (1 + (hashtext('c' || g) & 2147483647) % 1000000) from generate_series(1, ${POINT_COUNT}) as g);
  alter table public.perf_conc_points add primary key (n);
  analyze public.perf_conc_points;
`;
const TEARDOWN_SQL = 'drop table if exists public.perf_conc_points;';

/** Un passage de pgbench : retourne le résumé et les durées par script. */
function runPgbench(clients, seconds, tag, pools, workload) {
  execInContainer('sh', ['-c', `rm -f ${WORK}_${tag}.*`]);
  const files = workload.flatMap((item, index) => ['-f', `${WORK}_${index}.sql@${item.weight}`]);
  const threads = Math.min(clients, 4);
  const run = execInContainer('pgbench', [
    '-U', 'supabase_admin', '-d', 'postgres', '-n', '-M', 'prepared',
    '-D', `points=${pools.points}`, '-D', `zones=${pools.zones}`, '-c', String(clients), '-j', String(threads), '-T', String(seconds),
    '-l', `--log-prefix=${WORK}_${tag}`,
    ...files,
  ]);
  const log = execInContainer('sh', ['-c', `cat ${WORK}_${tag}.* 2>/dev/null; rm -f ${WORK}_${tag}.*`]);
  return { status: run.status, stderr: run.stderr, ...parseSummary(run.stdout), byScript: parseLog(log.stdout) };
}

export function main(argv = process.argv.slice(2)) {
  if (!isDatabaseRunning()) {
    console.error('La base locale ne tourne pas (npm run db:start).');
    return 1;
  }
  const seconds = numberOption(argv, '--seconds', 30);
  const warmup = numberOption(argv, '--warmup', 15);
  const clientsList = clientsOption(argv);
  const workload = workloadOption(argv);
  // Taille des ensembles d'essai : positions tirées (le trafic réel se concentre sur peu de cellules : 2 000 par défaut ; 20 000 = cas
  // pessimiste, mémoire froide) et positions dont la région sert à la recherche par zone (60 : une soixantaine de régions).
  const pointsOption = numberOption(argv, '--points', 2000);
  const zonesOption = numberOption(argv, '--zones', 60);

  const count = Number(runSql(`select count(*) from public.restaurants where owner_id = '${PERF_OWNER_ID}'`).stdout.trim());
  if (!(count >= 1_000_000)) {
    console.error(`Le jeu synthétique compte ${count} restaurants : générez-le d'abord (node scripts/perf/generate-restaurants.mjs).`);
    return 1;
  }

  const results = [];
  let exit = 0;
  let pools = { points: 0, zones: 0 };
  try {
    mustRunSql(SETUP_SQL, { user: 'supabase_admin' });
    // Le tirage par condensé peut retomber deux fois sur le même restaurant : le nombre de positions est lu, pas supposé.
    const available = Number(runSql('select count(*) from public.perf_conc_points', { user: 'supabase_admin' }).stdout.trim());
    if (!(available >= 1000)) throw new Error("Positions d'essai introuvables.");
    pools = { points: Math.min(pointsOption, available), zones: Math.min(zonesOption, available) };
    for (const [index, item] of workload.entries()) {
      execInContainer('sh', ['-c', `cat > ${WORK}_${index}.sql`], { input: item.sql });
    }
    // Échauffement : met les pages d'index et de table en mémoire ; non mesuré.
    runPgbench(8, warmup, 'warmup', pools, workload);

    for (const clients of clientsList) {
      const run = runPgbench(clients, seconds, `c${clients}`, pools, workload);
      if (run.status !== 0 || run.failed > 0 || !Number.isFinite(run.tps)) {
        console.error(`pgbench (${clients} clients) : échec (code ${run.status}, ${run.failed} transactions échouées).\n${run.stderr.trim()}`);
        exit = 1;
        continue;
      }
      const all = [...run.byScript.values()].flat();
      results.push({
        clients,
        tps: Math.round(run.tps),
        all: summarize(all),
        scripts: Object.fromEntries(workload.map((item, index) => [item.name, summarize(run.byScript.get(index) ?? [])])),
      });
    }
  } finally {
    runSql(TEARDOWN_SQL, { user: 'supabase_admin' });
    execInContainer('sh', ['-c', `rm -f ${WORK}_*`]);
  }

  if (argv.includes('--json')) {
    console.log(JSON.stringify({ restaurants: count, seconds, pools, workload: workload.map(({ name, weight }) => ({ name, weight })), results }, null, 2));
  } else {
    console.log(`Jeu synthétique : ${count.toLocaleString('fr-FR')} restaurants ; ${seconds} s par palier (échauffement : ${warmup} s) ; ${pools.points} positions et ${pools.zones} zones tirées.`);
    const description =
      workload.length === 1 ? 'Proximité seule (page 1).' : 'Mélange : 80 % proximité, 10 % nom courant avec position, 10 % zone sans position.';
    console.log(`${description} Durées en millisecondes.\n`);
    console.log('clients   tr/s | ensemble : méd.   p95    p99    max | proximité : méd.   p95    p99');
    const cell = (value, width) => String(value).padStart(width);
    for (const r of results) {
      const p = r.scripts.proximite;
      console.log(
        `${cell(r.clients, 7)} ${cell(r.tps, 6)} | ${cell(r.all.p50, 14)} ${cell(r.all.p95, 6)} ${cell(r.all.p99, 6)} ${cell(r.all.max, 6)} | ${cell(p.p50, 16)} ${cell(p.p95, 6)} ${cell(p.p99, 6)}`,
      );
    }
    console.log('\nPar type de requête (ensemble des paliers, p95 en ms) :');
    for (const r of results) {
      const detail = workload.map((item) => `${item.name} ${r.scripts[item.name].p95}`).join(' ; ');
      console.log(`  ${cell(r.clients, 3)} clients : ${detail}`);
    }
  }
  return exit;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
