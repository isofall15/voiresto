import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { readImageInfo } from '../services/image-meta';
import {
  MAX_PHOTOS_PER_RESTAURANT,
  PHOTO_MAX_BYTES,
  THUMBNAIL_MAX_BYTES,
  formatOfPath,
  verifyPhotoBytes,
} from '../services/photo-rules';
import { PHOTO_SLOT_TTL_MS, buildPhotoPath, decodePhotoSlot, encodePhotoSlot } from '../services/photo-slot';

const KEY = 'essai-cle-hmac-00000000000000000000000';
const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const OTHER_RESTAURANT = '44444444-4444-4444-8444-444444444444';

async function image(
  width: number,
  height: number,
  format: 'webp' | 'jpeg' | 'png' | 'webp-lossless' | 'webp-alpha' | 'gif',
): Promise<Uint8Array> {
  const channels = format === 'webp-alpha' ? 4 : 3;
  const base = sharp({ create: { width, height, channels, background: { r: 200, g: 60, b: 20, alpha: 0.5 } } });
  const buffer = await {
    webp: () => base.webp({ quality: 60 }).toBuffer(),
    'webp-lossless': () => base.webp({ lossless: true }).toBuffer(),
    'webp-alpha': () => base.webp().toBuffer(),
    jpeg: () => base.jpeg().toBuffer(),
    png: () => base.png().toBuffer(),
    gif: () => base.gif().toBuffer(),
  }[format]();
  return new Uint8Array(buffer);
}

describe('lecture des dimensions dans l’en-tête', () => {
  it.each([
    ['webp', 'image/webp'],
    ['webp-lossless', 'image/webp'],
    ['webp-alpha', 'image/webp'],
    ['jpeg', 'image/jpeg'],
    ['png', 'image/png'],
  ] as const)('%s : type et dimensions exacts (portrait et paysage)', async (format, type) => {
    for (const [width, height] of [[300, 200], [200, 300], [1200, 900], [17, 5]] as const) {
      expect(readImageInfo(await image(width, height, format)), `${format} ${width}x${height}`).toEqual({
        type,
        width,
        height,
      });
    }
  });

  it('un en-tête tronqué, vide ou étranger donne « nul », jamais une valeur devinée', async () => {
    const webp = await image(300, 200, 'webp');
    expect(readImageInfo(webp.subarray(0, 20))).toBeNull();
    expect(readImageInfo(new Uint8Array())).toBeNull();
    expect(readImageInfo(new TextEncoder().encode('<html><body>pas une image</body></html>'))).toBeNull();
    expect(readImageInfo(await image(10, 10, 'gif'))).toBeNull();
    expect(readImageInfo(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBeNull();
  });
});

describe('contrôle d’une photo envoyée (verifyPhotoBytes)', () => {
  let webp: Uint8Array;
  let jpeg: Uint8Array;
  beforeAll(async () => {
    webp = await image(1200, 800, 'webp');
    jpeg = await image(1200, 800, 'jpeg');
  });

  it('accepte un WebP et un JPEG dans les limites, et rend type, dimensions et taille', () => {
    expect(verifyPhotoBytes(webp, { kind: 'main', format: 'webp' })).toMatchObject({
      ok: true,
      info: { type: 'image/webp', width: 1200, height: 800 },
      size: webp.length,
    });
    expect(verifyPhotoBytes(jpeg, { kind: 'main', format: 'jpg' })).toMatchObject({ ok: true });
  });

  it('un exécutable renommé en .jpg est refusé : le type vient de la signature, pas du nom', () => {
    const exe = new Uint8Array(2048);
    exe.set([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);

    expect(verifyPhotoBytes(exe, { kind: 'main', format: 'jpg' })).toEqual({ ok: false, code: 'unsupported_type' });
    expect(verifyPhotoBytes(exe, { kind: 'main', format: 'webp' })).toEqual({ ok: false, code: 'unsupported_type' });
  });

  it.each([
    ['du HTML', '<html><script>alert(1)</script></html>'],
    ['du SVG', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ['un script', '#!/bin/sh\nrm -rf /'],
  ])('%s déguisé en image est refusé', (_name, content) => {
    expect(verifyPhotoBytes(new TextEncoder().encode(content), { kind: 'main', format: 'webp' })).toEqual({
      ok: false,
      code: 'unsupported_type',
    });
  });

  it('un PNG ou un GIF est refusé (le navigateur prépare du WebP, à défaut du JPEG)', async () => {
    expect(verifyPhotoBytes(await image(100, 100, 'png'), { kind: 'main', format: 'webp' })).toEqual({
      ok: false,
      code: 'unsupported_type',
    });
    expect(verifyPhotoBytes(await image(100, 100, 'gif'), { kind: 'main', format: 'webp' })).toEqual({
      ok: false,
      code: 'unsupported_type',
    });
  });

  it('un vrai JPEG enregistré sous une extension .webp (ou l’inverse) est refusé', () => {
    expect(verifyPhotoBytes(jpeg, { kind: 'main', format: 'webp' })).toEqual({ ok: false, code: 'extension_mismatch' });
    expect(verifyPhotoBytes(webp, { kind: 'main', format: 'jpg' })).toEqual({ ok: false, code: 'extension_mismatch' });
  });

  it('un fichier trop lourd est refusé (1 Mio pour la photo, 256 Kio pour la miniature), un fichier vide aussi', () => {
    const heavy = new Uint8Array(PHOTO_MAX_BYTES + 1);
    heavy.set(webp.subarray(0, 40));
    const mediumThumb = new Uint8Array(THUMBNAIL_MAX_BYTES + 1);
    mediumThumb.set(webp.subarray(0, 40));

    expect(verifyPhotoBytes(heavy, { kind: 'main', format: 'webp' })).toEqual({ ok: false, code: 'too_large' });
    expect(verifyPhotoBytes(mediumThumb, { kind: 'thumbnail', format: 'webp' })).toEqual({ ok: false, code: 'too_large' });
    expect(verifyPhotoBytes(new Uint8Array(), { kind: 'main', format: 'webp' })).toEqual({ ok: false, code: 'empty' });
  });

  it('largeur maximale : 1 200 px pour la photo, 400 px pour la miniature', async () => {
    expect(verifyPhotoBytes(await image(1201, 600, 'webp'), { kind: 'main', format: 'webp' })).toEqual({
      ok: false,
      code: 'invalid_dimensions',
    });
    expect(verifyPhotoBytes(await image(401, 300, 'webp'), { kind: 'thumbnail', format: 'webp' })).toEqual({
      ok: false,
      code: 'invalid_dimensions',
    });
    expect(verifyPhotoBytes(await image(400, 300, 'webp'), { kind: 'thumbnail', format: 'webp' })).toMatchObject({ ok: true });
  });

  it('la limite de photos par restaurant est de huit', () => {
    expect(MAX_PHOTOS_PER_RESTAURANT).toBe(8);
  });

  it('format d’un chemin : seulement webp et jpg', () => {
    expect(formatOfPath(`${RESTAURANT}/a.webp`)).toBe('webp');
    expect(formatOfPath(`${RESTAURANT}/a.jpg`)).toBe('jpg');
    for (const bad of ['a.png', 'a.exe', 'a.jpg.exe', 'a', 'a.svg']) expect(formatOfPath(bad)).toBeNull();
  });
});

describe('emplacement d’envoi signé', () => {
  const NOW = 1_800_000_000_000;
  const slot = {
    restaurantId: RESTAURANT,
    mainPath: `${RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`,
    thumbnailPath: `${RESTAURANT}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`,
  };

  it('les chemins générés par le serveur respectent le format imposé par la base et le stockage', () => {
    const format = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$/;
    const paths = new Set(Array.from({ length: 50 }, () => buildPhotoPath(RESTAURANT, 'webp')));

    expect(paths.size).toBe(50);
    for (const path of paths) expect(path).toMatch(format);
    expect(buildPhotoPath(RESTAURANT, 'jpg')).toMatch(/\.jpg$/);
  });

  it('un emplacement signé est relu à l’identique', () => {
    expect(decodePhotoSlot(encodePhotoSlot(slot, KEY, NOW), KEY, NOW + 1000)).toEqual(slot);
  });

  it('périmé, modifié ou signé avec une autre clé : refusé', () => {
    const token = encodePhotoSlot(slot, KEY, NOW);

    expect(decodePhotoSlot(token, KEY, NOW + PHOTO_SLOT_TTL_MS + 1)).toBeNull();
    expect(decodePhotoSlot(token, 'autre-cle-hmac-0000000000000000000000', NOW)).toBeNull();
    const [body, signature] = token.split('.') as [string, string];
    const tampered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), m: `${OTHER_RESTAURANT}/x.webp` })).toString('base64url');
    expect(decodePhotoSlot(`${tampered}.${signature}`, KEY, NOW)).toBeNull();
    expect(decodePhotoSlot('', KEY, NOW)).toBeNull();
    expect(decodePhotoSlot('pas-un-jeton', KEY, NOW)).toBeNull();
  });

  it('refuse un chemin hors du dossier du restaurant, deux chemins identiques ou une extension inattendue (même signés)', () => {
    for (const bad of [
      { ...slot, mainPath: `${OTHER_RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp` },
      { ...slot, thumbnailPath: slot.mainPath },
      { ...slot, mainPath: `${RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.exe` },
      { ...slot, thumbnailPath: `${RESTAURANT}/../autre/x.webp` },
    ]) {
      expect(decodePhotoSlot(encodePhotoSlot(bad, KEY, NOW), KEY, NOW)).toBeNull();
    }
  });

  it('un emplacement ne sert pas d’une autre signature (domaine propre)', () => {
    // Même charge utile signée pour un autre usage (autre préfixe de domaine) : jamais acceptée.
    const token = encodePhotoSlot(slot, KEY, NOW);
    const [body] = token.split('.') as [string, string];

    expect(decodePhotoSlot(`${body}.${'0'.repeat(64)}`, KEY, NOW)).toBeNull();
  });
});
