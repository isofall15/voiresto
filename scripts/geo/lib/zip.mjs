import { inflateRawSync } from 'node:zlib';

// Lecteur minimal d'archives ZIP (format utilisé par les fichiers XLSX), sans dépendance : les scripts d'import
// n'ajoutent aucun paquet (CLAUDE.md, section 2). Il lit l'index central, puis décompresse chaque entrée à la demande.
// Hors périmètre, volontairement refusé avec une erreur claire : ZIP64, chiffrement, méthodes autres que « stockée » (0)
// et « deflate » (8).

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_FILE_HEADER = 0x02014b50;
const LOCAL_FILE_HEADER = 0x04034b50;

/** Taille maximale d'une entrée décompressée : protège la mémoire contre une archive piégée (« bombe de décompression »). */
const MAX_ENTRY_BYTES = 256 * 1024 * 1024;

/**
 * @param {Buffer} buffer contenu de l'archive
 * @returns {Map<string, { read: () => Buffer }>} entrées de l'archive, par nom de fichier
 */
export function readZip(buffer) {
  let end = -1;
  // L'enregistrement de fin d'index se trouve dans les 64 Kio + 22 octets de la fin du fichier.
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === END_OF_CENTRAL_DIRECTORY) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Archive ZIP illisible : fin d’index introuvable.');

  const entryCount = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  if (entryCount === 0xffff || offset === 0xffffffff)
    throw new Error('Archive ZIP64 non prise en charge.');

  /** @type {Map<string, { read: () => Buffer }>} */
  const entries = new Map();
  for (let index = 0; index < entryCount; index++) {
    if (buffer.readUInt32LE(offset) !== CENTRAL_FILE_HEADER) {
      throw new Error('Archive ZIP illisible : index central corrompu.');
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;

    if (name.endsWith('/')) continue; // dossier
    entries.set(name, {
      read() {
        if (flags & 0x1) throw new Error(`Entrée chiffrée non prise en charge : ${name}`);
        if (uncompressedSize > MAX_ENTRY_BYTES)
          throw new Error(`Entrée trop volumineuse : ${name}`);
        if (buffer.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER) {
          throw new Error(`Archive ZIP illisible : en-tête local de ${name}.`);
        }
        const start =
          localOffset +
          30 +
          buffer.readUInt16LE(localOffset + 26) +
          buffer.readUInt16LE(localOffset + 28);
        const raw = buffer.subarray(start, start + compressedSize);
        if (method === 0) return Buffer.from(raw);
        if (method === 8) return inflateRawSync(raw, { maxOutputLength: MAX_ENTRY_BYTES });
        throw new Error(`Méthode de compression ${method} non prise en charge (${name}).`);
      },
    });
  }
  return entries;
}
