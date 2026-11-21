import { readZip } from './zip.mjs';

// Lecteur minimal de classeurs XLSX (OOXML), sans dépendance : texte et nombres des cellules, rien d'autre (ni formules
// évaluées, ni styles). Suffit aux tableaux « COD-AB » publiés par OCHA (une feuille par niveau administratif).

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Décode les entités XML (nommées et numériques). */
export function decodeXml(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (match, entity) => {
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return ENTITIES[entity] ?? match;
  });
}

/** Texte de tous les éléments <t> d'un fragment (une chaîne partagée peut être découpée en plusieurs segments). */
function textOf(fragment) {
  let text = '';
  for (const match of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g))
    text += decodeXml(match[1]);
  return text;
}

/** « AB » → 27 (index de colonne à partir de 0). */
export function columnIndex(letters) {
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((match) => textOf(match[1]));
}

function parseSheet(xml, sharedStrings) {
  const rows = [];
  for (const rowMatch of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row = [];
    for (const cell of (rowMatch[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cell[1];
      const reference = /\br="([A-Z]+)\d+"/.exec(attributes);
      if (!reference) continue;
      const type = /\bt="([^"]+)"/.exec(attributes)?.[1];
      const body = cell[2] ?? '';
      let value = '';
      if (type === 'inlineStr') value = textOf(body);
      else {
        const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        if (raw !== undefined) {
          value = type === 's' ? (sharedStrings[Number(raw)] ?? '') : decodeXml(raw);
        }
      }
      row[columnIndex(reference[1])] = value;
    }
    // Les cellules absentes (trous) deviennent des chaînes vides.
    rows.push(Array.from(row, (value) => value ?? ''));
  }
  return rows;
}

/**
 * @param {Buffer} buffer contenu du fichier .xlsx
 * @returns {Record<string, string[][]>} lignes de chaque feuille (toutes les valeurs en texte), par nom de feuille
 */
export function readXlsx(buffer) {
  const zip = readZip(buffer);
  const read = (name) => zip.get(name)?.read().toString('utf8');

  const workbook = read('xl/workbook.xml');
  const relationships = read('xl/_rels/workbook.xml.rels');
  if (!workbook || !relationships)
    throw new Error('Classeur XLSX illisible : classeur ou relations absents.');

  const targets = new Map();
  for (const match of relationships.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /\bId="([^"]+)"/.exec(match[1])?.[1];
    const target = /\bTarget="([^"]+)"/.exec(match[1])?.[1];
    if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }

  const sharedStrings = parseSharedStrings(read('xl/sharedStrings.xml'));
  /** @type {Record<string, string[][]>} */
  const sheets = {};
  for (const match of workbook.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = /\bname="([^"]+)"/.exec(match[1])?.[1];
    const relationId = /\br:id="([^"]+)"/.exec(match[1])?.[1];
    const path = relationId ? targets.get(relationId) : undefined;
    const xml = path ? read(path) : undefined;
    if (name && xml !== undefined) sheets[decodeXml(name)] = parseSheet(xml, sharedStrings);
  }
  return sheets;
}
