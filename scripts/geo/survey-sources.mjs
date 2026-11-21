import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertAllowedUrl } from './lib/download.mjs';
import { readCountryCodes } from './build-country-bounds.mjs';

// Sondage des sources de limites administratives de chaque pays du cahier (docs/geography-coverage.md) : pour chacun, la fiche
// OCHA « COD-AB » de la plateforme HDX existe-t-elle, sous quelle licence, à quelle date, avec combien d'unités par niveau ?
// Le sondage NE TÉLÉCHARGE AUCUN jeu de données (seulement la fiche publique de chaque jeu) et ne charge rien en base : il
// prépare les pays suivants dans l'ordre du cahier. Ce qui n'est pas lisible sur la fiche reste « inconnu » : rien n'est déduit.
//
//   npm run geo:survey

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const API = 'https://data.humdata.org/api/3/action/package_show?id=';

/**
 * Niveaux annoncés dans la description d'une fiche COD-AB, par exemple « - Admin 1: 14 region ».
 * @returns {{ level: number, count: number, name: string }[] | null} null si la description n'en cite aucun
 */
export function parseLevelsFromNotes(notes) {
  const levels = [];
  for (const line of String(notes ?? '').split(/\r?\n/)) {
    const match = /Admin\s*(\d)\s*:\s*([\d.,]+)(?:[ \t]+(.+?))?[ \t]*$/i.exec(line);
    if (!match) continue;
    const count = Number(match[2].replace(/[.,]/g, ''));
    if (Number.isFinite(count)) {
      levels.push({
        level: Number(match[1]),
        count,
        name: (match[3] ?? '').trim().replace(/[.;,]$/, ''),
      });
    }
  }
  return levels.length > 0 ? levels : null;
}

/** Résumé d'une fiche HDX (champs utiles au rapport de couverture ; tout le reste est ignoré). */
export function summarizePackage(iso2, iso3, pkg) {
  const xlsx = (pkg.resources ?? []).find(
    (resource) => String(resource.format).toUpperCase() === 'XLSX',
  );
  return {
    iso2,
    iso3,
    status: 'fiche trouvée',
    dataset: pkg.name,
    title: pkg.title,
    codLevel: pkg.cod_level ?? null,
    licence: pkg.license_id ?? null,
    licenceTitle: pkg.license_title ?? null,
    datasetDate: pkg.dataset_date ?? null,
    lastModified: pkg.last_modified ? String(pkg.last_modified).slice(0, 10) : null,
    source: pkg.dataset_source ?? null,
    levels: parseLevelsFromNotes(pkg.notes),
    xlsx: xlsx
      ? { name: xlsx.name, size: xlsx.size ?? null, url: xlsx.download_url ?? null }
      : null,
  };
}

/** Interroge la fiche COD-AB d'un pays ; une fiche absente ou une panne est consignée, jamais devinée. */
export async function surveyCountry(iso2, iso3, fetcher = fetch) {
  const url = `${API}cod-ab-${iso3.toLowerCase()}`;
  assertAllowedUrl(url);
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) });
    if (response.status === 404) return { iso2, iso3, status: 'aucune fiche COD-AB' };
    if (!response.ok) return { iso2, iso3, status: `erreur ${response.status}` };
    const body = await response.json();
    if (!body?.success || !body.result) return { iso2, iso3, status: 'réponse inattendue' };
    return summarizePackage(iso2, iso3, body.result);
  } catch (error) {
    return {
      iso2,
      iso3,
      status: `injoignable (${error instanceof Error ? error.name : 'erreur'})`,
    };
  }
}

async function main() {
  const countries = readCountryCodes(
    fs.readFileSync(path.join(root, 'supabase', 'seed', '002_countries.sql'), 'utf8'),
  );
  const results = [];
  for (const { iso2, iso3 } of countries) {
    const result = await surveyCountry(iso2, iso3);
    results.push(result);
    const levels = result.levels?.map((level) => `${level.count} ${level.name}`).join(', ') ?? '-';
    process.stdout.write(
      `${iso2} ${iso3} : ${result.status}${result.licence ? ` | ${result.licence}` : ''} | ${levels}\n`,
    );
  }
  const out = {
    surveyedOn: new Date().toISOString().slice(0, 10),
    method:
      'Fiche publique « cod-ab-<iso3> » de la plateforme HDX (API CKAN package_show). Aucun jeu de données téléchargé. ' +
      '« levels » est lu dans la description de la fiche ; null : à lire sur la fiche.',
    countries: results,
  };
  fs.mkdirSync(path.join(root, 'scripts', 'geo', 'data'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'scripts', 'geo', 'data', 'coverage-survey.json'),
    `${JSON.stringify(out, null, 2)}\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
