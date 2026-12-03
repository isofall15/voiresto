/**
 * Fichier CSV des listes de l'administration : séparateur « ; » et marque d'ordre des octets (ouverture directe dans un
 * tableur), fins de ligne CRLF. Une cellule qui commence comme une formule est neutralisée par une apostrophe : une valeur
 * saisie par un tiers (nom de restaurant) ne doit jamais être exécutée à l'ouverture du fichier.
 */
const SEPARATOR = ';';
const BOM = '﻿';
const FORMULA_START = /^[=+\-@\t\r]/;

export type CsvValue = string | number | null | undefined;

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  const raw = String(value);
  const safe = typeof value === 'string' && FORMULA_START.test(raw) ? `'${raw}` : raw;
  return /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(headers: readonly string[], rows: readonly (readonly CsvValue[])[]): string {
  const lines = [headers, ...rows].map((cells) => cells.map(csvCell).join(SEPARATOR));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}
