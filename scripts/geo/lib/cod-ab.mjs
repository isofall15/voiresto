import { excelSerialToIsoDate, normalizeName } from './normalize.mjs';

// Lecture des tableaux « COD-AB » d'OCHA (limites administratives communes), publiés sur la plateforme HDX : un classeur
// par pays, une feuille par niveau, avec le nom, le code de lieu (« P-code ») et le code du parent de chaque unité. Deux modèles
// de classeur existent, tous deux lus ici pour que le même outil serve tous les pays :
//
//  - « standard » (modèle récent, `<iso3>_admin<N>`) : colonnes `adm<N>_name`, `adm<N>_pcode`, parents, noms dans une autre langue
//    (`adm<N>_name1` à 3, langues `lang1` à 3), centre (`center_lat`, `center_lon`, facultatif), `version` et `valid_on` ;
//  - « legacy » (anciens modèles : tableau de recensement, `tza_admbnda_adm<N>_...`, `ADM<N>`) : colonnes `ADM<N>_EN`, `ADM<N>_PCODE`
//    (et `ADM<N>_FR` s'il existe), sans centre, sans version ni date : la configuration du pays les fournit.
//
// Une unité répétée sur plusieurs lignes (les classeurs anciens répètent le niveau supérieur sur chaque ligne du niveau inférieur)
// est lue UNE fois, par son code ; deux noms différents pour un même code arrêtent la lecture.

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

/** Feuille d'un niveau : `<iso3>_admin<N>` (standard) ou la feuille dont le nom contient « adm<N> » (anciens modèles). */
function findSheet(sheets, { iso3, template }, sourceLevel) {
  if (template === 'legacy') {
    const pattern = new RegExp(`(^|_)adm${sourceLevel}($|_)`, 'i');
    const names = Object.keys(sheets).filter((name) => pattern.test(name));
    if (names.length !== 1)
      throw new Error(
        `Feuille du niveau ${sourceLevel} introuvable ou ambiguë (${names.join(', ') || 'aucune'}).`,
      );
    return { name: names[0], rows: sheets[names[0]] };
  }
  const name = `${iso3.toLowerCase()}_admin${sourceLevel}`;
  return { name, rows: sheets[name] };
}

/**
 * @param {Record<string, string[][]>} sheets feuilles du classeur (voir lib/xlsx.mjs)
 * @param {{ iso3: string, template?: 'standard' | 'legacy', levels: { sourceLevel: number, code: string }[] }} options
 *   `levels` : niveaux de la source à lire, du plus haut au plus bas (le premier n'a pas de parent).
 * @returns {{ units: object[], versions: string[], validOn: string[], withoutCenter: number }}
 */
export function parseCodAb(sheets, { iso3, template = 'standard', levels }) {
  const legacy = template === 'legacy';
  const units = [];
  const versions = new Set();
  const validOn = new Set();
  let withoutCenter = 0;

  for (const [position, level] of levels.entries()) {
    const n = level.sourceLevel;
    const { name: sheetName, rows } = findSheet(sheets, { iso3, template }, n);
    if (!rows || rows.length < 2) throw new Error(`Feuille « ${sheetName} » absente ou vide.`);
    const header = rows[0];

    const nameColumn = indexOfColumn(header, legacy ? `ADM${n}_EN` : `adm${n}_name`, sheetName);
    const codeColumn = indexOfColumn(header, legacy ? `ADM${n}_PCODE` : `adm${n}_pcode`, sheetName);
    const parentLevel = position === 0 ? undefined : levels[position - 1];
    const parentColumn =
      parentLevel === undefined
        ? -1
        : indexOfColumn(
            header,
            legacy ? `ADM${parentLevel.sourceLevel}_PCODE` : `adm${parentLevel.sourceLevel}_pcode`,
            sheetName,
          );

    // Centre, version et date : facultatifs (absents des anciens modèles et de quelques classeurs récents).
    const latColumn = header.indexOf('center_lat');
    const lonColumn = header.indexOf('center_lon');
    const versionColumn = header.indexOf('version');
    const validOnColumn = header.indexOf('valid_on');

    // Noms dans une autre langue : colonnes adm<N>_name1 à 3 (langues lang1 à 3) ; `ADM<N>_FR` des anciens modèles.
    const alternatives = legacy
      ? [{ name: header.indexOf(`ADM${n}_FR`), language: 'fr' }]
      : [1, 2, 3].map((index) => ({
          name: header.indexOf(`adm${n}_name${index}`),
          languageColumn: header.indexOf(`lang${index}`),
        }));

    const seen = new Map();
    for (const row of rows.slice(1)) {
      if (row.every((cell) => cell === '')) continue;
      const code = (row[codeColumn] ?? '').trim();
      // Nom : la colonne principale ; à défaut, la première autre langue renseignée (certains classeurs ne remplissent que celle-là).
      let name = normalizeName(row[nameColumn] ?? '');
      if (name === '') {
        for (const alt of alternatives) {
          if (alt.name >= 0 && normalizeName(row[alt.name] ?? '') !== '') {
            name = normalizeName(row[alt.name]);
            break;
          }
        }
      }
      if (code === '' || name === '') {
        throw new Error(
          `Ligne incomplète dans « ${sheetName} » : code « ${code} », nom « ${name} ».`,
        );
      }
      if (seen.has(code)) {
        if (seen.get(code) !== name)
          throw new Error(
            `Deux noms pour le code « ${code} » dans « ${sheetName} » : « ${seen.get(code)} » et « ${name} ».`,
          );
        continue;
      }
      seen.set(code, name);

      const translations = {};
      for (const alt of alternatives) {
        if (alt.name < 0) continue;
        const language = legacy ? alt.language : (row[alt.languageColumn] ?? '').trim();
        const value = normalizeName(row[alt.name] ?? '');
        if (value !== '' && value !== name && LANGUAGES.includes(language))
          translations[language] = value;
      }

      // Centre : absent des deux colonnes (certains pays n'en publient pas) ou présent dans les deux ; un seul des deux est une erreur.
      const hasLat = latColumn >= 0 && (row[latColumn] ?? '') !== '';
      const hasLon = lonColumn >= 0 && (row[lonColumn] ?? '') !== '';
      if (hasLat !== hasLon) {
        throw new Error(
          `Centre incomplet pour le code « ${code} » dans « ${sheetName} » : center_lat et center_lon vont ensemble.`,
        );
      }
      let lat = null;
      let lon = null;
      if (hasLat) {
        lat = readCoordinate(row[latColumn], 90, 'center_lat');
        lon = readCoordinate(row[lonColumn], 180, 'center_lon');
      } else withoutCenter++;

      if (versionColumn >= 0 && (row[versionColumn] ?? '') !== '') versions.add(row[versionColumn]);
      if (validOnColumn >= 0 && (row[validOnColumn] ?? '') !== '')
        validOn.add(excelSerialToIsoDate(row[validOnColumn]));
      units.push({
        level: level.code,
        code,
        parent: parentLevel === undefined ? null : (row[parentColumn] ?? '').trim(),
        name,
        translations,
        lat,
        lon,
      });
    }
  }
  return { units, versions: [...versions].sort(), validOn: [...validOn].sort(), withoutCenter };
}
