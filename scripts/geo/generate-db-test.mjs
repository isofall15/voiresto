import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostedCheckQuery } from './lib/hosted-check.mjs';
import { sqlText } from './lib/normalize.mjs';

// Test de base de données GÉNÉRÉ (pgTAP) : pour chaque pays importé, les niveaux déclarés et les effectifs par niveau attendus,
// lus dans scripts/geo/data/<pays>.json. Il prouve que les graines chargées par « supabase db reset » donnent exactement ce que
// décrivent les fichiers de données versionnés. Les contraintes de hiérarchie (parent d'un autre pays, cycle, doublon de code...)
// sont éprouvées dans 05-geography et 26-geography-read-and-import.
//
//   npm run geo:dbtest

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDirectory = path.join(root, 'scripts', 'geo', 'data');
export const DB_TEST_FILE = path.join(
  root,
  'supabase',
  'tests',
  'database',
  '27-geography-imported-countries.test.sql',
);

export function readDatasets() {
  return fs
    .readdirSync(dataDirectory)
    .filter((file) => /^[a-z]{2}\.json$/.test(file))
    .sort()
    .map((file) => JSON.parse(fs.readFileSync(path.join(dataDirectory, file), 'utf8')));
}

/** Texte attendu pour les niveaux d'un pays : « code:niveau du cahier:obligatoire », séparés par des virgules, par profondeur. */
export function expectedLevels(dataset) {
  return [...dataset.levels]
    .sort((a, b) => a.depth - b.depth)
    .map((level) => `${level.code}:${level.hierarchyLevel ?? '-'}:${level.isRequired}`)
    .join(',');
}

/** Texte attendu pour les effectifs : « code=nombre » par niveau qui a des unités, par profondeur. */
export function expectedCounts(dataset) {
  return [...dataset.levels]
    .sort((a, b) => a.depth - b.depth)
    .map((level) => [level.code, dataset.units.filter((unit) => unit.level === level.code).length])
    .filter(([, count]) => count > 0)
    .map(([code, count]) => `${code}=${count}`)
    .join(',');
}

export function generateDbTest(datasets) {
  const total = datasets.reduce((sum, dataset) => sum + dataset.units.length, 0);
  const levelsTotal = datasets.reduce((sum, dataset) => sum + dataset.levels.length, 0);
  const lines = [
    '-- Pays importés (prompt 13) : niveaux déclarés et effectifs par niveau de chaque pays, comparés aux fichiers de données',
    '-- versionnés (scripts/geo/data/<pays>.json).',
    '--',
    '-- FICHIER GÉNÉRÉ par scripts/geo/generate-db-test.mjs : ne pas modifier à la main (« npm run geo:dbtest »).',
    'begin;',
    '',
    `select plan(${datasets.length * 3 + 6});`,
    '',
    '-- Ensemble : chaque pays importé a ses niveaux et ses subdivisions, et seulement eux.',
    'select is(',
    '  (select count(distinct r.country_id)::int from public.administrative_regions as r),',
    `  ${datasets.length}, 'tous les pays importés ont des subdivisions'`,
    ');',
    'select is(',
    '  (select count(*)::int from public.administrative_regions),',
    `  ${total}, 'nombre total de subdivisions chargées : somme des fichiers de données'`,
    ');',
    'select is(',
    '  (select count(*)::int from public.country_admin_levels),',
    `  ${levelsTotal}, 'nombre total de niveaux déclarés : somme des fichiers de données'`,
    ');',
    'select is(',
    '  (select count(*)::int from public.countries as c',
    '   where c.id in (select country_id from public.administrative_regions) and c.bbox_west is null),',
    "  0, 'chaque pays importé a son emprise (contrôle de plausibilité des coordonnées)'",
    ');',
    '',
    "-- Requête de contrôle des bases hébergées (scripts/geo/hosted-check.sql) : jouée ici pour qu'elle ne puisse pas se périmer.",
    'select is(',
    `  (select count(*)::int from (${hostedCheckQuery(datasets)}) as q),`,
    `  ${datasets.length}, 'la requête de contrôle hébergée couvre les ${datasets.length} pays'`,
    ');',
    'select is(',
    `  (select count(*)::int from (${hostedCheckQuery(datasets)}) as q where q.resultat <> 'ok'),`,
    "  0, 'la requête de contrôle hébergée ne signale aucun écart sur une base chargée par les données de départ'",
    ');',
    '',
  ];
  for (const dataset of datasets) {
    const iso2 = sqlText(dataset.iso2);
    lines.push(
      `-- ${dataset.iso2}`,
      'select is(',
      "  (select string_agg(l.code || ':' || coalesce(l.hierarchy_level::text, '-') || ':' || l.is_required::text, ',' order by l.depth)",
      `   from public.country_admin_levels as l join public.countries as c on c.id = l.country_id where c.iso2 = ${iso2}),`,
      `  ${sqlText(expectedLevels(dataset))},`,
      `  ${sqlText(`${dataset.iso2} : niveaux locaux, correspondance avec le cahier et caractère obligatoire`)}`,
      ');',
      'select is(',
      "  (select string_agg(g.code || '=' || g.n::text, ',' order by g.depth)",
      '   from (select l.code, l.depth, count(*) as n from public.administrative_regions as r',
      '         join public.country_admin_levels as l on l.id = r.level_id',
      `         join public.countries as c on c.id = r.country_id where c.iso2 = ${iso2}`,
      '         group by l.code, l.depth) as g),',
      `  ${sqlText(expectedCounts(dataset))},`,
      `  ${sqlText(`${dataset.iso2} : effectifs par niveau (fichier de données)`)}`,
      ');',
      'select is(',
      '  (select count(*)::int from public.administrative_regions as r',
      `   join public.countries as c on c.id = r.country_id where c.iso2 = ${iso2} and not r.is_active),`,
      `  ${dataset.units.filter((unit) => unit.active === false).length},`,
      `  ${sqlText(`${dataset.iso2} : unités masquées (nom absent de la source)`)}`,
      ');',
      '',
    );
  }
  lines.push('select * from finish();', '', 'rollback;', '');
  return lines.join('\n');
}

async function main() {
  fs.writeFileSync(DB_TEST_FILE, generateDbTest(readDatasets()));
  process.stdout.write(`${path.relative(root, DB_TEST_FILE)} écrit.\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
