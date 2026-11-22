import { sqlNumber, sqlText } from './normalize.mjs';

// Génère le script de données de départ d'un pays (supabase/seed/) à partir du fichier de données versionné.
// Le script est IDEMPOTENT : rejoué, il met à jour les lignes existantes (clé : pays, niveau et code de la source) sans
// créer de doublon. Il ne contient que des valeurs issues du fichier de données ; aucune valeur n'est saisie à la main.

function row(values) {
  return `  (${values.join(', ')})`;
}

/**
 * @param {{ iso2: string, source: any, levels: any[], units: any[] }} dataset
 * @returns {string} texte SQL
 */
export function generateCountrySeed(dataset) {
  const { iso2, source } = dataset;
  const provenance = `${source.name} — ${source.publisher}`.slice(0, 200);
  const version = `${source.version}, valide au ${source.validOn}`.slice(0, 100);
  const levels = [...dataset.levels].sort((a, b) => a.depth - b.depth);
  const levelByCode = new Map(levels.map((level) => [level.code, level]));

  const lines = [];
  lines.push(
    `-- Subdivisions administratives de ${iso2} : niveaux du pays et unités importées.`,
    '--',
    '-- FICHIER GÉNÉRÉ par scripts/geo/build.mjs à partir de scripts/geo/data/' +
      `${iso2.toLowerCase()}.json : ne pas modifier à la main (relancer « npm run geo:build -- ${iso2} »).`,
    `-- Source : ${source.name}.`,
    `-- Éditeur : ${source.publisher}.`,
    `-- Page : ${source.datasetPage}`,
    `-- Licence : ${source.licenceName} (${source.licenceUrl}).`,
    `-- Version : ${source.version}, valide au ${source.validOn} ; récupérée le ${source.retrievedOn} ;` +
      ` empreinte SHA-256 du fichier : ${source.sha256}.`,
    '-- Script idempotent : rejoué, il met à jour les lignes (même pays, même niveau, même code) sans doublon.',
    "-- L'activation du pays (countries.is_active) est une décision d'exploitation : elle n'est écrite ni ici ni à chaque rejeu.",
    '',
    '-- Niveaux administratifs du pays (nom local de chaque niveau).',
    'insert into public.country_admin_levels (country_id, depth, code, labels, hierarchy_level, is_required)',
    'select c.id, v.depth, v.code, v.labels::jsonb, v.hierarchy_level::public.hierarchy_level, v.is_required',
    'from public.countries as c',
    'cross join (values',
    levels
      .map((level) =>
        row([
          sqlNumber(level.depth),
          sqlText(level.code),
          sqlText(JSON.stringify(level.labels)),
          level.hierarchyLevel ? sqlText(level.hierarchyLevel) : 'null',
          level.isRequired ? 'true' : 'false',
        ]),
      )
      .join(',\n'),
    ') as v (depth, code, labels, hierarchy_level, is_required)',
    `where c.iso2 = ${sqlText(iso2)}`,
    'on conflict (country_id, depth) do update set',
    '  code = excluded.code,',
    '  labels = excluded.labels,',
    '  hierarchy_level = excluded.hierarchy_level,',
    '  is_required = excluded.is_required;',
    '',
  );

  for (const level of levels) {
    const units = dataset.units.filter((unit) => unit.level === level.code);
    if (units.length === 0) continue;
    const parentLevelCode =
      units[0].parent === null
        ? null
        : dataset.units.find((u) => u.code === units[0].parent)?.level;
    if (units[0].parent !== null && (!parentLevelCode || !levelByCode.has(parentLevelCode))) {
      throw new Error(`Niveau du parent introuvable pour « ${level.code} ».`);
    }

    lines.push(
      `-- ${level.labels.fr ?? level.code} : ${units.length} unité(s).`,
      'insert into public.administrative_regions',
      '  (country_id, parent_id, level_id, code, name, translations, source, data_version, centroid, is_active)',
      'select c.id, ' +
        (parentLevelCode ? 'p.id' : 'null::uuid') +
        ', l.id, v.code, v.name, v.translations::jsonb, ' +
        `${sqlText(provenance)}, ${sqlText(version)},`,
      '  extensions.st_setsrid(extensions.st_makepoint(v.lon::double precision, v.lat::double precision), 4326)::extensions.geography,',
      '  v.is_active',
      'from public.countries as c',
      `join public.country_admin_levels as l on l.country_id = c.id and l.code = ${sqlText(level.code)}`,
      'cross join (values',
      units
        .map((unit) =>
          row([
            sqlText(unit.code),
            unit.parent === null ? 'null' : sqlText(unit.parent),
            sqlText(unit.name),
            sqlText(JSON.stringify(unit.translations ?? {})),
            // Centre absent de la source (quelques pays) : NULL, jamais une valeur devinée.
            unit.lon === null ? 'null' : sqlNumber(unit.lon),
            unit.lat === null ? 'null' : sqlNumber(unit.lat),
            // Une unité masquée n'est jamais proposée dans les listes (raison dans le fichier de données).
            unit.active === false ? 'false' : 'true',
          ]),
        )
        .join(',\n'),
      ') as v (code, parent_code, name, translations, lon, lat, is_active)',
    );
    if (parentLevelCode) {
      lines.push(
        `join public.country_admin_levels as pl on pl.country_id = c.id and pl.code = ${sqlText(parentLevelCode)}`,
        'join public.administrative_regions as p on p.country_id = c.id and p.level_id = pl.id and p.code = v.parent_code::text',
      );
    }
    lines.push(
      `where c.iso2 = ${sqlText(iso2)}`,
      'on conflict (country_id, level_id, code) where code is not null do update set',
      '  parent_id = excluded.parent_id,',
      '  name = excluded.name,',
      '  translations = excluded.translations,',
      '  source = excluded.source,',
      '  data_version = excluded.data_version,',
      '  centroid = excluded.centroid,',
      '  is_active = excluded.is_active;',
      '',
    );
  }
  return `${lines.join('\n')}`;
}
