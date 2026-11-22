import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDataset, readCountryBounds } from './check-quality.mjs';
import { parseCodAb } from './lib/cod-ab.mjs';
import { fetchVerified } from './lib/download.mjs';
import { generateCountrySeed } from './lib/seed-sql.mjs';
import { readXlsx } from './lib/xlsx.mjs';

// Import d'un pays : téléchargement vérifié, lecture, normalisation, contrôle de qualité, puis écriture du fichier de
// données versionné (scripts/geo/data/<pays>.json) et du script de données de départ (supabase/seed/).
//
//   npm run geo:build -- SN
//
// Étapes (docs/geography-strategy.md, section 5) : 3 récupération, 4 normalisation, 5 contrôles automatiques. La revue
// humaine (étape 6) et l'activation du pays (étape 8) restent des décisions du propriétaire du projet.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cacheDirectory = path.join(root, '.geo-cache');

/**
 * @param {any} config contenu de scripts/geo/countries/<pays>.json
 * @param {Buffer} workbook classeur COD-AB téléchargé
 * @returns le jeu de données normalisé (structure du fichier scripts/geo/data/<pays>.json)
 */
export function buildDataset(config, workbook) {
  const sheets = readXlsx(workbook);
  const sourceLevels = config.levels
    .filter((level) => level.sourceLevel !== null && level.sourceLevel !== undefined)
    .sort((a, b) => a.depth - b.depth)
    .map((level) => ({ sourceLevel: level.sourceLevel, code: level.code }));
  const parsed = parseCodAb(sheets, {
    iso3: config.iso3,
    template: config.source.template ?? 'standard',
    levels: sourceLevels,
  });

  // Version et date de validité : lues dans le classeur (modèle récent) ; les anciens modèles n'en portent pas : la configuration
  // les fournit alors (lues sur la fiche de la source), et un classeur qui en porte une autre que celle consignée arrête l'import.
  if (
    parsed.versions.length > 1 ||
    (parsed.versions.length === 1 && parsed.versions[0] !== config.source.version)
  ) {
    throw new Error(
      `Version de la source inattendue : ${parsed.versions.join(', ')} (consignée : ${config.source.version}).`,
    );
  }
  if (parsed.validOn.length > 1) {
    throw new Error(`Dates de validité multiples dans la source : ${parsed.validOn.join(', ')}.`);
  }
  const validOn = parsed.validOn[0] ?? config.source.validOn;
  if (!config.source.version || !validOn) {
    throw new Error(
      'Version et date de validité absentes du classeur : les consigner dans la configuration du pays.',
    );
  }

  // Unités MASQUÉES (jamais proposées dans les listes) : seules celles que la configuration du pays nomme, avec la raison. Un code
  // inconnu arrête l'import : une raison ne doit jamais rester attachée à une unité qui n'existe plus dans la source.
  const hiddenUnits = config.hiddenUnits ?? {};
  const codes = new Set(parsed.units.map((unit) => unit.code));
  for (const code of Object.keys(hiddenUnits)) {
    if (!codes.has(code)) throw new Error(`Unité masquée inconnue dans la source : ${code}.`);
  }

  return {
    iso2: config.iso2,
    iso3: config.iso3,
    source: { ...config.source, validOn },
    levels: config.levels.map((level) => ({
      depth: level.depth,
      code: level.code,
      labels: level.labels,
      hierarchyLevel: level.hierarchyLevel ?? null,
      isRequired: level.isRequired,
      expectedCount: level.expectedCount ?? null,
      ...(level.coverage ? { coverage: level.coverage } : {}),
    })),
    units: parsed.units
      .map((unit) => ({
        level: unit.level,
        code: unit.code,
        parent: unit.parent,
        name: unit.name,
        translations: unit.translations,
        lat: unit.lat,
        lon: unit.lon,
        ...(hiddenUnits[unit.code] ? { active: false, hiddenReason: hiddenUnits[unit.code] } : {}),
      }))
      // Ordre stable : par profondeur du niveau puis par code (relectures et différences lisibles).
      .sort((a, b) => {
        const depth = (code) => config.levels.find((level) => level.code === code).depth;
        return depth(a.level) - depth(b.level) || a.code.localeCompare(b.code);
      }),
  };
}

/** Écrit le fichier de données : une unité par ligne, pour des différences lisibles entre deux versions. */
export function formatDataset(dataset) {
  const { units, ...rest } = dataset;
  const head = JSON.stringify(rest, null, 2).replace(/\n}$/, '');
  const body = units.map((unit) => `    ${JSON.stringify(unit)}`).join(',\n');
  return `${head},\n  "units": [\n${body}\n  ]\n}\n`;
}

async function main(argv) {
  const iso2 = (argv[0] ?? '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso2)) {
    process.stderr.write('Usage : npm run geo:build -- <code pays ISO à deux lettres>\n');
    return 2;
  }
  const configFile = path.join(root, 'scripts', 'geo', 'countries', `${iso2.toLowerCase()}.json`);
  if (!fs.existsSync(configFile)) {
    process.stderr.write(
      `Aucune configuration pour ${iso2} (${path.relative(root, configFile)}).\n`,
    );
    return 2;
  }
  const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));

  const workbook = await fetchVerified({
    url: config.source.downloadUrl,
    sha256: config.source.sha256,
    cacheDirectory,
    fileName: config.source.file,
  });
  const dataset = buildDataset(config, workbook);

  const bounds = readCountryBounds()?.countries?.[iso2];
  const problems = checkDataset(dataset, bounds ? { bounds } : {});
  if (problems.length > 0) {
    for (const item of problems) process.stderr.write(`[${item.code}] ${item.message}\n`);
    process.stderr.write(`Import interrompu : ${problems.length} problème(s) de qualité.\n`);
    return 1;
  }

  const dataFile = path.join(root, 'scripts', 'geo', 'data', `${iso2.toLowerCase()}.json`);
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  fs.writeFileSync(dataFile, formatDataset(dataset));

  const seedFile = path.join(
    root,
    'supabase',
    'seed',
    config.seedFile ?? `005_geography_${iso2.toLowerCase()}.sql`,
  );
  fs.writeFileSync(seedFile, generateCountrySeed(dataset));

  const perLevel = dataset.levels
    .map(
      (level) =>
        `${level.code} ${dataset.units.filter((unit) => unit.level === level.code).length}`,
    )
    .join(', ');
  process.stdout.write(
    `${iso2} : ${dataset.units.length} unités (${perLevel}).\n` +
      `  données : ${path.relative(root, dataFile)}\n  seed    : ${path.relative(root, seedFile)}\n`,
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
