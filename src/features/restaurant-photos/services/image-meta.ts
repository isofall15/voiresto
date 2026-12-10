/**
 * Lecture des DIMENSIONS d'une image dans son en-tête binaire (WebP, JPEG, PNG), sans bibliothèque ni décodage : seuls les
 * premiers octets sont lus. Le serveur s'en sert pour vérifier ce que le navigateur annonce (largeur maximale, miniature) et
 * pour renseigner la base ; un en-tête tronqué ou incohérent donne `null`, jamais une valeur devinée.
 * `hasPositionMetadata` cherche en plus, dans tout le fichier, l'endroit où la photo a été prise.
 */

export type ImageKind = 'image/webp' | 'image/jpeg' | 'image/png';
export type ImageInfo = { type: ImageKind; width: number; height: number };

const u16le = (b: Uint8Array, i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
const u16be = (b: Uint8Array, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u24le = (b: Uint8Array, i: number) => u16le(b, i) | ((b[i + 2] ?? 0) << 16);
const u32le = (b: Uint8Array, i: number) => (u24le(b, i) | ((b[i + 3] ?? 0) << 24)) >>> 0;
const u32be = (b: Uint8Array, i: number) => ((u16be(b, i) << 16) | u16be(b, i + 2)) >>> 0;
const ascii = (b: Uint8Array, i: number, length: number) =>
  String.fromCharCode(...Array.from(b.subarray(i, i + length)));

function readWebp(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length < 30 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return null;
  const chunk = ascii(bytes, 12, 4);

  if (chunk === 'VP8 ') {
    // Image avec perte : code de départ 9d 01 2a, puis largeur et hauteur sur 14 bits.
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { type: 'image/webp', width: u16le(bytes, 26) & 0x3fff, height: u16le(bytes, 28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    // Image sans perte : signature 0x2f, puis (largeur - 1) et (hauteur - 1) sur 14 bits chacune.
    if (bytes[20] !== 0x2f) return null;
    const bits = u32le(bytes, 21);
    return { type: 'image/webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    // Format étendu : dimensions de la toile sur 24 bits, moins un.
    return { type: 'image/webp', width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
  }
  return null;
}

function readJpeg(bytes: Uint8Array): ImageInfo | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let index = 2;
  while (index + 8 < bytes.length) {
    if (bytes[index] !== 0xff) {
      index += 1;
      continue;
    }
    const marker = bytes[index + 1] ?? 0;
    // Remplissage (0xFF répétés) ou marqueur sans longueur (début d'image, redémarrages, fin).
    if (marker === 0xff) {
      index += 1;
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      index += 2;
      continue;
    }
    // Début de trame (SOF) : hauteur puis largeur ; les marqueurs C4, C8 et CC ne sont pas des trames.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { type: 'image/jpeg', height: u16be(bytes, index + 5), width: u16be(bytes, index + 7) };
    }
    index += 2 + u16be(bytes, index + 2);
  }
  return null;
}

function readPng(bytes: Uint8Array): ImageInfo | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || !signature.every((value, i) => bytes[i] === value)) return null;
  if (ascii(bytes, 12, 4) !== 'IHDR') return null;
  return { type: 'image/png', width: u32be(bytes, 16), height: u32be(bytes, 20) };
}

const EXIF_PREFIX = 'Exif\u0000\u0000';
/** Champ d'un EXIF qui renvoie au répertoire GPS. */
const GPS_DIRECTORY_TAG = 0x8825;
/** Noms des propriétés XMP qui portent une position. */
const XMP_POSITION_NAMES = ['GPSLatitude', 'GPSLongitude'];
/**
 * Bornes d'une photo ordinaire (un ou deux blocs EXIF, quelques dizaines de champs). Au-delà, le fichier est refusé sans être
 * lu davantage : un fichier fabriqué pour cela ne doit pas occuper le serveur.
 */
const MAX_EXIF_BLOCKS = 8;
const MAX_EXIF_FIELDS = 512;

/** Position de `text` (ASCII) dans `bytes` à partir de `from`, ou -1. */
function findAscii(bytes: Uint8Array, text: string, from = 0): number {
  const first = text.charCodeAt(0);
  for (let i = bytes.indexOf(first, from); i >= 0 && i + text.length <= bytes.length; i = bytes.indexOf(first, i + 1)) {
    let length = 1;
    while (length < text.length && bytes[i + length] === text.charCodeAt(length)) length += 1;
    if (length === text.length) return i;
  }
  return -1;
}

/** Vrai si le bloc TIFF d'un EXIF, qui commence à `start`, annonce un répertoire GPS ou ne peut pas être lu. */
function tiffMayHoldPosition(bytes: Uint8Array, start: number): boolean {
  const order = ascii(bytes, start, 2);
  if (order !== 'II' && order !== 'MM') return true;
  const u16 = order === 'II' ? u16le : u16be;
  const u32 = order === 'II' ? u32le : u32be;
  if (u16(bytes, start + 2) !== 42) return true;
  const directory = start + u32(bytes, start + 4);
  if (directory + 2 > bytes.length) return true;
  const count = u16(bytes, directory);
  if (count > MAX_EXIF_FIELDS || directory + 2 + count * 12 > bytes.length) return true;
  for (let field = 0; field < count; field += 1) {
    if (u16(bytes, directory + 2 + field * 12) === GPS_DIRECTORY_TAG) return true;
  }
  return false;
}

/** Début des blocs « EXIF » d'un WebP écrits sans préfixe (conteneur RIFF : nom, taille, données de longueur paire). */
function bareWebpExifBlocks(bytes: Uint8Array): number[] {
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return [];
  const starts: number[] = [];
  for (let offset = 12; offset + 8 <= bytes.length && starts.length <= MAX_EXIF_BLOCKS; ) {
    const size = u32le(bytes, offset + 4);
    const start = offset + 8;
    if (ascii(bytes, offset, 4) === 'EXIF' && ascii(bytes, start, EXIF_PREFIX.length) !== EXIF_PREFIX) starts.push(start);
    offset = start + size + (size % 2);
  }
  return starts;
}

/**
 * Vrai si l'image porte l'endroit où elle a été prise (EXIF ou XMP). Le navigateur le retire en préparant la photo ; si cette
 * préparation est contournée, le serveur refuse le fichier au lieu de le publier. Le fichier ENTIER est examiné (un second
 * cliché peut suivre la fin d'un JPEG) et un bloc EXIF illisible compte comme une position : dans le doute, on refuse.
 */
export function hasPositionMetadata(bytes: Uint8Array): boolean {
  const blocks = bareWebpExifBlocks(bytes);
  for (let at = findAscii(bytes, EXIF_PREFIX); at >= 0 && blocks.length <= MAX_EXIF_BLOCKS; at = findAscii(bytes, EXIF_PREFIX, at + 1)) {
    blocks.push(at + EXIF_PREFIX.length);
  }
  return (
    blocks.length > MAX_EXIF_BLOCKS ||
    blocks.some((start) => tiffMayHoldPosition(bytes, start)) ||
    XMP_POSITION_NAMES.some((name) => findAscii(bytes, name) >= 0)
  );
}

/** Type réel et dimensions d'une image d'après ses octets ; `null` si ce n'est pas un WebP, un JPEG ou un PNG lisible. */
export function readImageInfo(bytes: Uint8Array): ImageInfo | null {
  return readWebp(bytes) ?? readJpeg(bytes) ?? readPng(bytes);
}
