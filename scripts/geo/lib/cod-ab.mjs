import { excelSerialToIsoDate, normalizeName } from './normalize.mjs';

// Lecture des tableaux « COD-AB » d'OCHA (limites administratives communes), publiés sur la plateforme HDX : un classeur
// par pays, une feuille par niveau (`<iso3>_admin1`, `<iso3>_admin2`, …), avec le nom, le code de lieu (« P-code »), le code
// du parent et le centre de chaque unité. Le format est identique d'un pays à l'autre : ce lecteur sert tous les pays.

const LANGUAGES = ['fr', 'en', 'es', 'pt', 'ar'];

function indexOfColumn(header, name, sheet) {
  const index = header.indexOf(name);
  if (index < 0) throw new Error(`Colonne « ${name} » absente de la feuille « ${sheet} ».`);
  return index;
}

function readCoordinate(value, limit, label) {
  const number = Number(value);
  if (value === '' || !Number.isFinite(number) || Math.abs(number) > limit) {
    throw new Error(`Coordonnée « ${label} » invalide : « ${value} ».`);
  }
  // Six décimales (environ 11 cm) : la précision du reste de l'application.
  return Math.round(number * 1e6) / 1e6;
}

/**
 * @param {Record<string, string[][]>} sheets feuilles du classeur (voir lib/xlsx.mjs)
 * @param {{ iso3: string, levels: { sourceLevel: number, code: string }[] }} options
 *   `levels` : niveaux de la source à lire, du plus haut au plus bas (le niveau 1 n'a pas de parent).
 * @returns {{ units: object[], versions: string[], validOn: string[] }}
 */
export function parseCodAb(sheets, { iso3, levels }) {
  const prefix = iso3.toLowerCase();
  const units = [];
  const versions = new Set();
  const validOn = new Set();

  for (const [position, level] of levels.entries()) {
    const sheetName = `${prefix}_admin${level.sourceLevel}`;
    const rows = sheets[sheetName];
    if (!rows || rows.length < 2) throw new Error(`Feuille « ${sheetName} » absente ou vide.`);
    const header = rows[0];
    const n = level.sourceLevel;

    const nameColumn = indexOfColumn(header, `adm${n}_name`, sheetName);
    const codeColumn = indexOfColumn(header, `adm${n}_pcode`, sheetName);
    const latColumn = indexOfColumn(header, 'center_lat', sheetName);
    const lonColumn = indexOfColumn(header, 'center_lon', sheetName);
    const versionColumn = indexOfColumn(header, 'version', sheetName);
    const validOnColumn = indexOfColumn(header, 'valid_on', sheetName);
    const parentLevel = position === 0 ? undefined : levels[position - 1];
    const parentColumn =
      parentLevel === undefined
        ? -1
        : indexOfColumn(header, `adm${parentLevel.sourceLevel}_pcode`, sheetName);
    // Noms dans une autre langue (colonnes adm<N>_name1 à 3, langues lang1 à 3) : repris s'ils appartiennent aux cinq langues.
    const alternatives = [1, 2, 3].map((index) => ({
      name: header.indexOf(`adm${n}_name${index}`),
      language: header.indexOf(`lang${index}`),
    }));

    for (const row of rows.slice(1)) {
      if (row.every((cell) => cell === '')) continue;
      const code = (row[codeColumn] ?? '').trim();
      const name = normalizeName(row[nameColumn] ?? '');
      if (code === '' || name === '') {
        throw new Error(
          `Ligne incomplète dans « ${sheetName} » : code « ${code} », nom « ${name} ».`,
        );
      }

      const translations = {};
      for (const alt of alternatives) {
        if (alt.name < 0 || alt.language < 0) continue;
        const language = (row[alt.language] ?? '').trim();
        const value = normalizeName(row[alt.name] ?? '');
        if (value !== '' && LANGUAGES.includes(language)) translations[language] = value;
      }

      versions.add(row[versionColumn] ?? '');
      validOn.add(excelSerialToIsoDate(row[validOnColumn] ?? ''));
      units.push({
        level: level.code,
        code,
        parent: parentLevel === undefined ? null : (row[parentColumn] ?? '').trim(),
        name,
        translations,
        lat: readCoordinate(row[latColumn] ?? '', 90, 'center_lat'),
        lon: readCoordinate(row[lonColumn] ?? '', 180, 'center_lon'),
      });
    }
  }
  return { units, versions: [...versions].sort(), validOn: [...validOn].sort() };
}
