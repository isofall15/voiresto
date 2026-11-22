import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertAllowedUrl } from './lib/download.mjs';

// Second recoupement des EFFECTIFS : pour chaque pays importé, le nombre d'unités de chaque niveau est comparé à celui que publie
// geoBoundaries (métadonnées de son API publique : aucun jeu de données téléchargé). C'est un contrôle de plausibilité, pas une
// preuve : geoBoundaries reprend souvent les mêmes sources officielles, parfois dans une version plus ancienne (l'année représentée
// est indiquée). Un écart n'est donc pas une erreur : il est consigné et expliqué si possible (docs/geography-coverage.md).
//
//   npm run geo:crosscheck

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dataDirectory = path.join(root, 'scripts', 'geo', 'data');

export async function fetchLevel(iso3, depth, fetcher = fetch) {
  const url = `https://www.geoboundaries.org/api/current/gbOpen/${iso3}/ADM${depth}/`;
  assertAllowedUrl(url);
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) return null;
    const body = await response.json();
    return {
      count: Number(body.admUnitCount),
      year: String(body.boundaryYearRepresented ?? ''),
      licence: String(body.boundaryLicense ?? ''),
      source: String(body.boundarySource ?? ''),
    };
  } catch {
    return null;
  }
}

async function main() {
  const results = [];
  for (const file of fs.readdirSync(dataDirectory).sort()) {
    if (!/^[a-z]{2}\.json$/.test(file)) continue;
    const dataset = JSON.parse(fs.readFileSync(path.join(dataDirectory, file), 'utf8'));
    const levels = [];
    for (const level of dataset.levels) {
      const ours = dataset.units.filter((unit) => unit.level === level.code).length;
      if (ours === 0) continue;
      const other = await fetchLevel(dataset.iso3, level.depth);
      levels.push({ depth: level.depth, code: level.code, ours, geoBoundaries: other });
    }
    results.push({ iso2: dataset.iso2, iso3: dataset.iso3, levels });
    process.stdout.write(
      `${dataset.iso2} : ${levels.map((l) => `${l.code} ${l.ours} / ${l.geoBoundaries ? l.geoBoundaries.count : '?'}`).join(' ; ')}\n`,
    );
  }
  const out = {
    checkedOn: new Date().toISOString().slice(0, 10),
    method:
      "Métadonnées publiques de l'API geoBoundaries (gbOpen, niveau ADM<profondeur>) : nombre d'unités et année représentée. Aucun jeu de données téléchargé.",
    countries: results,
  };
  fs.writeFileSync(
    path.join(dataDirectory, 'second-source-counts.json'),
    `${JSON.stringify(out, null, 2)}\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
