import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchVerified, sha256 } from './lib/download.mjs';
import { sqlNumber, sqlText } from './lib/normalize.mjs';

// Emprises des pays (rectangle englobant) pour le contrôle de plausibilité des coordonnées GPS : une latitude et une
// longitude inversées, ou un point manifestement hors du pays, déclenchent un avertissement (docs/geography-strategy.md,
// section 9). Ce n'est PAS une limite administrative : un point proche d'une frontière n'est jamais refusé.
//
// Source : Natural Earth, « Admin 0 – Countries », échelle 1:10 000 000, version 5.1.2 (dépôt nvkelso/natural-earth-vector).
// Licence : domaine public, sans autorisation ni mention obligatoire (https://www.naturalearthdata.com/about/terms-of-use/,
// page lue le 21/11/2026). Les 24 pays sont ceux de supabase/seed/002_countries.sql, dans l'ordre du cahier.
//
//   npm run geo:bounds

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = {
  name: 'Natural Earth, Admin 0 – Countries, 1:10m',
  version: 'v5.1.2',
  url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson',
  file: 'ne_10m_admin_0_countries-v5.1.2.geojson',
  sha256: '239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255',
  licence: 'Domaine public',
  licenceUrl: 'https://www.naturalearthdata.com/about/terms-of-use/',
  retrievedOn: '2026-11-22',
};

/** Pays du cahier (code ISO alpha-2 et alpha-3), lus dans le script de données des pays. */
export function readCountryCodes(seedText) {
  return [...seedText.matchAll(/^\s+\('([A-Z]{2})', '([A-Z]{3})',/gm)].map((match) => ({
    iso2: match[1],
    iso3: match[2],
  }));
}

/** Rectangle englobant d'une géométrie Polygon ou MultiPolygon GeoJSON. */
export function boundingBox(geometry) {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [lon, lat] of ring) {
        if (lon < west) west = lon;
        if (lon > east) east = lon;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
      }
    }
  }
  // Arrondi vers l'EXTÉRIEUR à 3 décimales (environ 110 m) : l'emprise ne rétrécit jamais.
  const down = (value) => Math.floor(value * 1000) / 1000;
  const up = (value) => Math.ceil(value * 1000) / 1000;
  return { west: down(west), south: down(south), east: up(east), north: up(north) };
}

/** Emprises des pays demandés, avec recoupement du code alpha-3 ET du code alpha-2 de la source. */
export function boundsForCountries(geojson, countries) {
  const result = {};
  for (const { iso2, iso3 } of countries) {
    const feature = geojson.features.find((candidate) => candidate.properties.ADM0_A3 === iso3);
    if (!feature) throw new Error(`Pays introuvable dans Natural Earth : ${iso3}.`);
    const codes = [feature.properties.ISO_A2, feature.properties.ISO_A2_EH];
    if (!codes.includes(iso2)) {
      throw new Error(
        `Incohérence de codes pour ${iso3} : attendu ${iso2}, source ${codes.join('/')}.`,
      );
    }
    result[iso2] = boundingBox(feature.geometry);
  }
  return result;
}

export function generateBoundsSeed(countries, bounds, source) {
  const rows = countries.map(({ iso2 }) => {
    const b = bounds[iso2];
    return `  (${sqlText(iso2)}, ${sqlNumber(b.west)}, ${sqlNumber(b.south)}, ${sqlNumber(b.east)}, ${sqlNumber(b.north)})`;
  });
  return [
    '-- Emprises des pays (contrôle de plausibilité des coordonnées GPS : avertissement, jamais un refus de frontière).',
    '--',
    `-- FICHIER GÉNÉRÉ par scripts/geo/build-country-bounds.mjs : ne pas modifier à la main (« npm run geo:bounds »).`,
    `-- Source : ${source.name}, version ${source.version} (${source.url}).`,
    `-- Licence : ${source.licence} (${source.licenceUrl}). Récupérée le ${source.retrievedOn} ; empreinte SHA-256 : ${source.sha256}.`,
    "-- Rectangle englobant arrondi vers l'extérieur à 3 décimales. Script idempotent (clé : code ISO alpha-2).",
    '',
    'update public.countries as c',
    'set bbox_west = v.west, bbox_south = v.south, bbox_east = v.east, bbox_north = v.north',
    'from (values',
    rows.join(',\n'),
    ') as v (iso2, west, south, east, north)',
    'where c.iso2 = v.iso2;',
    '',
  ].join('\n');
}

async function main() {
  const seedFile = path.join(root, 'supabase', 'seed', '002_countries.sql');
  const countries = readCountryCodes(fs.readFileSync(seedFile, 'utf8'));
  if (countries.length === 0) throw new Error('Aucun pays lu dans 002_countries.sql.');

  const buffer = await fetchVerified({
    url: SOURCE.url,
    sha256: SOURCE.sha256 === '' ? undefined : SOURCE.sha256,
    cacheDirectory: path.join(root, '.geo-cache'),
    fileName: SOURCE.file,
  });
  const digest = sha256(buffer);
  if (SOURCE.sha256 === '')
    process.stdout.write(
      `Empreinte du fichier source : ${digest} (à consigner dans SOURCE.sha256).\n`,
    );
  const source = { ...SOURCE, sha256: digest };

  const bounds = boundsForCountries(JSON.parse(buffer.toString('utf8')), countries);
  const out = {
    source: {
      name: source.name,
      version: source.version,
      url: source.url,
      sha256: source.sha256,
      licence: source.licence,
      licenceUrl: source.licenceUrl,
      retrievedOn: source.retrievedOn,
    },
    countries: bounds,
  };
  fs.mkdirSync(path.join(root, 'scripts', 'geo', 'data'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'scripts', 'geo', 'data', 'country-bounds.json'),
    `${JSON.stringify(out, null, 2)}\n`,
  );
  fs.writeFileSync(
    path.join(root, 'supabase', 'seed', '004_country_bounds.sql'),
    generateBoundsSeed(countries, bounds, source),
  );
  process.stdout.write(
    `${countries.length} emprises écrites (scripts/geo/data/country-bounds.json, supabase/seed/004_country_bounds.sql).\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
