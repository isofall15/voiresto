import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchKey } from './lib/normalize.mjs';

// Contrôle de qualité des données géographiques importées (docs/geography-strategy.md, section 5, étape 5) :
//   - hiérarchie : aucun orphelin, aucun cycle, parent d'un niveau strictement plus haut, premier niveau sans parent ;
//   - identité : aucun doublon de code, aucun homonyme sous un même parent et un même niveau, noms valables ;
//   - effectifs : comparés aux chiffres de la source quand elle les publie ;
//   - plausibilité : centres situés dans l'emprise du pays (avec marge) lorsque l'emprise est connue.
// Les fichiers contrôlés sont scripts/geo/data/<pays>.json ; le même contrôle tourne dans la suite de tests.

const LANGUAGES = new Set(['fr', 'en', 'es', 'pt', 'ar']);
const HIERARCHY_LEVELS = new Set(['region', 'department', 'arrondissement', 'commune', 'locality']);
/** Texte d'attente qu'une source met à la place d'un nom absent (« N/A », « null »...) : jamais montré à un restaurateur. */
const PLACEHOLDER_NAME = /^(n\/?a|na|null|none|inconnu|unknown|\?+)$/i;
/** Marge (degrés, environ 55 km) autour de l'emprise du pays : tolérance de généralisation et des frontières. */
export const BOUNDS_MARGIN_DEGREES = 0.5;

/**
 * @param {{ levels: any[], units: any[], iso2?: string }} dataset
 * @param {{ bounds?: { west: number, south: number, east: number, north: number } }} [options]
 * @returns {{ code: string, message: string }[]} problèmes trouvés (liste vide : données valables)
 */
export function checkDataset(dataset, options = {}) {
  /** @type {{ code: string, message: string }[]} */
  const problems = [];
  const problem = (code, message) => problems.push({ code, message });

  // --- Niveaux ---------------------------------------------------------------------------------------------------------
  const levelByCode = new Map();
  const depths = new Set();
  const hierarchyLevels = new Set();
  for (const level of dataset.levels) {
    if (!Number.isInteger(level.depth) || level.depth < 1 || level.depth > 10) {
      problem('level_depth', `Profondeur invalide pour le niveau « ${level.code} ».`);
    }
    if (depths.has(level.depth))
      problem('level_depth_duplicate', `Profondeur ${level.depth} en double.`);
    depths.add(level.depth);
    if (!/^[a-z][a-z0-9_]{0,49}$/.test(level.code))
      problem('level_code', `Code de niveau invalide : « ${level.code} ».`);
    if (levelByCode.has(level.code))
      problem('level_code_duplicate', `Code de niveau en double : « ${level.code} ».`);
    levelByCode.set(level.code, level);
    const labels = Object.entries(level.labels ?? {});
    if (labels.length === 0) problem('level_labels', `Niveau « ${level.code} » sans libellé.`);
    for (const [language, label] of labels) {
      if (!LANGUAGES.has(language) || typeof label !== 'string' || label.trim() === '') {
        problem(
          'level_labels',
          `Libellé invalide (« ${language} ») pour le niveau « ${level.code} ».`,
        );
      }
    }
    if (level.hierarchyLevel !== null && level.hierarchyLevel !== undefined) {
      if (!HIERARCHY_LEVELS.has(level.hierarchyLevel)) {
        problem('level_hierarchy', `Niveau du cahier inconnu : « ${level.hierarchyLevel} ».`);
      }
      if (hierarchyLevels.has(level.hierarchyLevel)) {
        problem(
          'level_hierarchy_duplicate',
          `Le niveau du cahier « ${level.hierarchyLevel} » est utilisé deux fois.`,
        );
      }
      hierarchyLevels.add(level.hierarchyLevel);
    }
  }
  const firstDepth = Math.min(...dataset.levels.map((level) => level.depth));

  // --- Unités : identité -----------------------------------------------------------------------------------------------
  const unitByCode = new Map();
  for (const unit of dataset.units) {
    if (
      typeof unit.code !== 'string' ||
      unit.code.trim() !== unit.code ||
      unit.code === '' ||
      unit.code.length > 50
    ) {
      problem('unit_code', `Code d'unité invalide : « ${unit.code} ».`);
    }
    if (unitByCode.has(unit.code))
      problem('unit_code_duplicate', `Code en double : « ${unit.code} ».`);
    unitByCode.set(unit.code, unit);
    if (
      typeof unit.name !== 'string' ||
      unit.name === '' ||
      unit.name !== unit.name.trim() ||
      unit.name.length > 200 ||
      /[\u0000-\u001f\u007f]/.test(unit.name)
    ) {
      problem('unit_name', `Nom invalide pour « ${unit.code} » : « ${unit.name} ».`);
    }
    // Une unité masquée (jamais proposée dans les listes) dit pourquoi ; un nom d'attente de la source ne doit jamais rester visible.
    if (
      unit.active === false &&
      (typeof unit.hiddenReason !== 'string' || unit.hiddenReason.trim() === '')
    ) {
      problem(
        'hidden_without_reason',
        `L'unité masquée « ${unit.code} » n'a pas de raison consignée.`,
      );
    }
    if (
      typeof unit.name === 'string' &&
      PLACEHOLDER_NAME.test(unit.name.trim()) &&
      unit.active !== false
    ) {
      problem(
        'placeholder_name',
        `« ${unit.code} » s'appelle « ${unit.name} » (nom d'attente de la source) : l'unité doit être masquée ou nommée.`,
      );
    }
    if (!levelByCode.has(unit.level))
      problem('unit_level', `Niveau inconnu « ${unit.level} » pour « ${unit.code} ».`);
    for (const [language, value] of Object.entries(unit.translations ?? {})) {
      if (!LANGUAGES.has(language) || typeof value !== 'string' || value === '') {
        problem('unit_translation', `Traduction invalide (« ${language} ») pour « ${unit.code} ».`);
      }
    }
  }

  // --- Unités : hiérarchie ---------------------------------------------------------------------------------------------
  for (const unit of dataset.units) {
    const level = levelByCode.get(unit.level);
    if (!level) continue;
    if (unit.parent === null || unit.parent === undefined) {
      if (level.depth !== firstDepth) {
        problem(
          'unit_without_parent',
          `« ${unit.code} » n'a pas de parent alors que son niveau n'est pas le premier.`,
        );
      }
      continue;
    }
    const parent = unitByCode.get(unit.parent);
    if (!parent) {
      problem(
        'orphan',
        `Orphelin : le parent « ${unit.parent} » de « ${unit.code} » n'existe pas.`,
      );
      continue;
    }
    const parentLevel = levelByCode.get(parent.level);
    if (parentLevel && parentLevel.depth >= level.depth) {
      problem(
        'level_order',
        `Le parent « ${parent.code} » de « ${unit.code} » n'est pas d'un niveau plus haut.`,
      );
    }
  }

  // Cycles : en suivant les parents, aucune unité ne doit se retrouver elle-même (ou dépasser le nombre d'unités).
  for (const unit of dataset.units) {
    const seen = new Set([unit.code]);
    let current = unit;
    while (current.parent !== null && current.parent !== undefined) {
      const next = unitByCode.get(current.parent);
      if (!next) break; // orphelin : déjà signalé
      if (seen.has(next.code)) {
        problem('cycle', `Cycle de parenté autour de « ${unit.code} ».`);
        break;
      }
      seen.add(next.code);
      current = next;
    }
  }

  // Homonymes sous un même parent et un même niveau (clé de recherche normalisée).
  const siblings = new Map();
  for (const unit of dataset.units) {
    const key = `${unit.parent ?? ''}|${unit.level}|${searchKey(unit.name)}`;
    const other = siblings.get(key);
    if (other)
      problem(
        'sibling_duplicate',
        `Homonymes sous le même parent : « ${other} » et « ${unit.code} » (${unit.name}).`,
      );
    else siblings.set(key, unit.code);
  }

  // --- Effectifs -------------------------------------------------------------------------------------------------------
  for (const level of dataset.levels) {
    if (level.expectedCount === null || level.expectedCount === undefined) continue;
    const count = dataset.units.filter((unit) => unit.level === level.code).length;
    if (count !== level.expectedCount) {
      problem(
        'count',
        `Niveau « ${level.code} » : ${count} unités, ${level.expectedCount} attendues par la source.`,
      );
    }
  }

  // --- Coordonnées -----------------------------------------------------------------------------------------------------
  const bounds = options.bounds;
  for (const unit of dataset.units) {
    // Centre absent de la source (quelques pays) : permis, mais jamais à moitié (latitude sans longitude).
    if (unit.lat === null && unit.lon === null) continue;
    if (
      !Number.isFinite(unit.lat) ||
      !Number.isFinite(unit.lon) ||
      Math.abs(unit.lat) > 90 ||
      Math.abs(unit.lon) > 180
    ) {
      problem('coordinates', `Coordonnées invalides pour « ${unit.code} ».`);
      continue;
    }
    if (
      bounds &&
      (unit.lon < bounds.west - BOUNDS_MARGIN_DEGREES ||
        unit.lon > bounds.east + BOUNDS_MARGIN_DEGREES ||
        unit.lat < bounds.south - BOUNDS_MARGIN_DEGREES ||
        unit.lat > bounds.north + BOUNDS_MARGIN_DEGREES)
    ) {
      problem('outside_country', `« ${unit.code} » (${unit.name}) est hors de l'emprise du pays.`);
    }
  }

  return problems;
}

/** Données et emprises versionnées du dépôt. */
const dataDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');

export function readDataset(iso2) {
  return JSON.parse(
    fs.readFileSync(path.join(dataDirectory, `${iso2.toLowerCase()}.json`), 'utf8'),
  );
}

export function readCountryBounds() {
  const file = path.join(dataDirectory, 'country-bounds.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

/** Contrôle tous les fichiers de données du dépôt ; renvoie le nombre de problèmes (0 = succès). */
export function main() {
  const bounds = readCountryBounds();
  let total = 0;
  for (const file of fs.readdirSync(dataDirectory).sort()) {
    if (!/^[a-z]{2}\.json$/.test(file)) continue;
    const dataset = JSON.parse(fs.readFileSync(path.join(dataDirectory, file), 'utf8'));
    const countryBounds = bounds?.countries?.[dataset.iso2];
    const problems = checkDataset(dataset, countryBounds ? { bounds: countryBounds } : {});
    process.stdout.write(
      `${dataset.iso2} : ${dataset.units.length} unités, ${problems.length === 0 ? 'aucun problème' : `${problems.length} problème(s)`}\n`,
    );
    for (const item of problems) process.stdout.write(`  - [${item.code}] ${item.message}\n`);
    total += problems.length;
  }
  return total;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main() === 0 ? 0 : 1;
}
