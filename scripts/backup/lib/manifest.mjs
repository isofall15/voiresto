/**
 * Manifeste d'une sauvegarde : ce que l'archive contient, avec des empreintes et des comptages de lignes qui
 * permettent de PROUVER, après une restauration, que rien ne manque (docs/runbooks/restauration.md).
 *
 * Les comptages viennent du fichier d'export lui-même (les blocs « COPY ... FROM stdin; » d'un export fait avec
 * `--use-copy`), jamais d'une seconde requête : un comptage séparé pourrait différer d'une ou deux lignes si le
 * site écrit pendant l'export, et ferait croire à un défaut qui n'existe pas.
 *
 * Module sans dépendance : utilisable par les scripts et par les tests.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

export const MANIFEST_FORMAT = 1;

// « COPY "public"."countries" ("id", "iso2") FROM stdin; » (identifiants entre guillemets : option --quote-all-identifier).
const COPY_HEADER = /^COPY "((?:[^"]|"")+)"\."((?:[^"]|"")+)" \(.*\) FROM stdin;$/;

/**
 * Compteur de lignes des blocs COPY d'un export. On lui donne les lignes une à une (`feed`) ; `result()` retourne
 * { « schéma.table » : nombre de lignes }. Une ligne de données ne peut pas contenir de saut de ligne brut (COPY
 * l'écrit « \n »), donc le comptage de lignes est exact. Le bloc se termine par une ligne « \. ».
 */
export class CopyRowCounter {
  #counts = new Map();
  #current = null;

  feed(line) {
    if (this.#current === null) {
      const match = COPY_HEADER.exec(line);
      if (match) {
        const name = `${match[1].replaceAll('""', '"')}.${match[2].replaceAll('""', '"')}`;
        this.#current = name;
        this.#counts.set(name, this.#counts.get(name) ?? 0);
      }
      return;
    }
    if (line === '\\.') {
      this.#current = null;
      return;
    }
    this.#counts.set(this.#current, (this.#counts.get(this.#current) ?? 0) + 1);
  }

  /** Vrai si un bloc COPY est resté ouvert (export tronqué). */
  get isOpen() {
    return this.#current !== null;
  }

  result() {
    return Object.fromEntries([...this.#counts.entries()].sort(([a], [b]) => a.localeCompare(b)));
  }
}

/** Comptage à partir d'un texte complet (tests et petits fichiers). */
export function countCopyRows(text) {
  const counter = new CopyRowCounter();
  for (const line of text.split('\n')) counter.feed(line.replace(/\r$/, ''));
  if (counter.isOpen) throw new Error("Export tronqué : un bloc COPY n'est pas terminé.");
  return counter.result();
}

/** Comptage en flux, pour un fichier volumineux. */
export async function countCopyRowsInFile(path) {
  const counter = new CopyRowCounter();
  const lines = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of lines) counter.feed(line);
  if (counter.isOpen) throw new Error("Export tronqué : un bloc COPY n'est pas terminé.");
  return counter.result();
}

/** Empreinte SHA-256 (hexadécimal) d'un fichier, lue en flux. */
export async function sha256File(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

export function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Construit le manifeste. `files` : [{ name, bytes, sha256 }] ; `rows` : { « schéma.table » : n }.
 * Ne contient AUCUNE donnée : seulement des noms de fichiers, des tailles, des empreintes et des comptages.
 */
export function buildManifest({ createdAt, files, rows, source = {} }) {
  return {
    format: MANIFEST_FORMAT,
    createdAt: createdAt.toISOString(),
    source,
    files: [...files].sort((a, b) => a.name.localeCompare(b.name)),
    rows,
    totalRows: Object.values(rows).reduce((sum, count) => sum + count, 0),
  };
}

/** Vérifie la forme d'un manifeste lu dans une archive. Lève une erreur claire sinon. */
export function parseManifest(text) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new Error("Manifeste illisible : ce n'est pas du JSON.");
  }
  if (manifest?.format !== MANIFEST_FORMAT) {
    throw new Error(`Format de manifeste inconnu (attendu : ${MANIFEST_FORMAT}).`);
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error('Manifeste invalide : aucun fichier déclaré.');
  }
  for (const file of manifest.files) {
    if (
      typeof file?.name !== 'string' ||
      !/^[a-z0-9._-]+$/i.test(file.name) ||
      !Number.isInteger(file.bytes) ||
      !/^[0-9a-f]{64}$/.test(file.sha256 ?? '')
    ) {
      throw new Error('Manifeste invalide : un fichier est mal décrit.');
    }
  }
  if (manifest.rows === null || typeof manifest.rows !== 'object') {
    throw new Error('Manifeste invalide : comptages absents.');
  }
  for (const [table, count] of Object.entries(manifest.rows)) {
    if (!/^[^.]+\..+$/.test(table) || !Number.isInteger(count) || count < 0) {
      throw new Error('Manifeste invalide : un comptage est mal décrit.');
    }
  }
  return manifest;
}

/**
 * Compare les comptages attendus et les comptages observés après restauration.
 * Retourne la liste des écarts ({ table, expected, actual }) ; vide si tout concorde.
 */
export function diffRowCounts(expected, actual) {
  const differences = [];
  for (const table of Object.keys(expected).sort()) {
    const found = actual[table] ?? null;
    if (found !== expected[table]) differences.push({ table, expected: expected[table], actual: found });
  }
  return differences;
}
