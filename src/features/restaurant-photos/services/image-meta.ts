/**
 * Lecture des DIMENSIONS d'une image dans son en-tête binaire (WebP, JPEG, PNG), sans bibliothèque ni décodage : seuls les
 * premiers octets sont lus. Le serveur s'en sert pour vérifier ce que le navigateur annonce (largeur maximale, miniature) et
 * pour renseigner la base ; un en-tête tronqué ou incohérent donne `null`, jamais une valeur devinée.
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

/** Type réel et dimensions d'une image d'après ses octets ; `null` si ce n'est pas un WebP, un JPEG ou un PNG lisible. */
export function readImageInfo(bytes: Uint8Array): ImageInfo | null {
  return readWebp(bytes) ?? readJpeg(bytes) ?? readPng(bytes);
}
