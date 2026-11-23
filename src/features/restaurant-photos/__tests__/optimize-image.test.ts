import { describe, expect, it, vi } from 'vitest';
import {
  ImageReadError,
  ImageTooLargeError,
  optimizeImage,
  planDimensions,
  type ImageCodec,
} from '../services/optimize-image';
import { PHOTO_MAX_WIDTH, PHOTO_TARGET_BYTES, THUMBNAIL_MAX_WIDTH } from '../services/photo-rules';

const file = new Blob(['x'], { type: 'image/jpeg' });

/** Codec simulé : le poids d'une image encodée dépend de ses pixels et de la qualité (comme un vrai encodeur). */
function fakeCodec(options: { width?: number; height?: number; webp?: boolean; bytesPerPixel?: number; decodeFails?: boolean } = {}) {
  const { width = 4000, height = 3000, webp = true, bytesPerPixel = 0.5 } = options;
  const encode = vi.fn(async (...args: Parameters<ImageCodec['encode']>) => {
    const [, w, h, type, quality] = args;
    const resultType = type === 'image/webp' && !webp ? 'image/png' : type;
    return new Blob([new Uint8Array(Math.round(w * h * bytesPerPixel * quality))], { type: resultType });
  });
  const codec: ImageCodec = {
    decode: vi.fn(async () => {
      if (options.decodeFails) throw new Error('illisible');
      return { width, height, handle: {} };
    }),
    encode,
    release: vi.fn(),
  };
  return { codec, encode };
}

describe('planDimensions', () => {
  it('réduit à la largeur maximale en gardant les proportions, sans jamais agrandir', () => {
    expect(planDimensions(4000, 3000, 1200)).toEqual({ width: 1200, height: 900 });
    expect(planDimensions(3000, 4000, 400)).toEqual({ width: 400, height: 533 });
    expect(planDimensions(800, 600, 1200)).toEqual({ width: 800, height: 600 });
    expect(planDimensions(1200, 600, 1200)).toEqual({ width: 1200, height: 600 });
  });
});

describe('optimizeImage : photo carrée (menus, ratio 1:1)', () => {
  it('rogne le plus grand carré centré (paysage) et le réduit à 1 200 px, miniature à 400 px', async () => {
    const { codec, encode } = fakeCodec({ width: 4000, height: 3000 });

    await optimizeImage(file, codec, { square: true });

    // Toutes les versions sont carrées : largeur égale à la hauteur, et la zone gardée est le carré centré de 3000 px.
    for (const call of encode.mock.calls) expect(call[1]).toBe(call[2]);
    expect(encode.mock.calls.every((call) => call[5]?.size === 3000 && call[5]?.x === 500 && call[5]?.y === 0)).toBe(true);
    const widths = encode.mock.calls.map((call) => call[1]);
    expect(Math.max(...widths)).toBe(1200);
    expect(widths).toContain(400);
  });

  it('portrait : le carré est centré en hauteur ; une petite image carrée n’est jamais agrandie', async () => {
    const portrait = fakeCodec({ width: 900, height: 1600 });
    await optimizeImage(file, portrait.codec, { square: true });
    expect(portrait.encode.mock.calls.every((call) => call[5]?.size === 900 && call[5]?.x === 0 && call[5]?.y === 350)).toBe(true);

    const small = fakeCodec({ width: 300, height: 300 });
    await optimizeImage(file, small.codec, { square: true });
    expect(Math.max(...small.encode.mock.calls.map((call) => call[1]))).toBe(300);
  });

  it('sans l’option, aucune zone n’est rognée (photos des restaurants)', async () => {
    const { codec, encode } = fakeCodec();

    await optimizeImage(file, codec);

    expect(encode.mock.calls.every((call) => call[5] === undefined)).toBe(true);
  });
});

describe('optimizeImage : préparation dans le navigateur', () => {
  it('produit une photo de 1 200 px et une miniature de 400 px au plus, en WebP, sous l’objectif de 200 Kio', async () => {
    const { codec } = fakeCodec();

    const result = await optimizeImage(file, codec);

    expect(result.format).toBe('webp');
    expect(result.main.type).toBe('image/webp');
    expect(result.main.size).toBeLessThanOrEqual(PHOTO_TARGET_BYTES);
    expect(result.thumbnail.size).toBeLessThan(result.main.size);
  });

  it('les tailles demandées à l’encodeur respectent 1 200 px (photo) et 400 px (miniature)', async () => {
    const { codec, encode } = fakeCodec();

    await optimizeImage(file, codec);

    const widths = encode.mock.calls.map((call) => call[1]);
    expect(Math.max(...widths)).toBeLessThanOrEqual(PHOTO_MAX_WIDTH);
    expect(widths).toContain(PHOTO_MAX_WIDTH);
    expect(widths).toContain(THUMBNAIL_MAX_WIDTH);
    // Aucune version de la photo n'est plus large que 1 200 px, aucune miniature plus large que 400 px.
    const thumbnailCalls = encode.mock.calls.filter((call) => call[1] <= THUMBNAIL_MAX_WIDTH);
    expect(thumbnailCalls.length).toBeGreaterThan(0);
  });

  it('une image plus petite que la limite n’est jamais agrandie', async () => {
    const { codec, encode } = fakeCodec({ width: 300, height: 200 });

    await optimizeImage(file, codec);

    expect(Math.max(...encode.mock.calls.map((call) => call[1]))).toBe(300);
  });

  it('baisse la qualité puis la taille jusqu’à passer sous l’objectif de poids', async () => {
    const { codec, encode } = fakeCodec({ bytesPerPixel: 1 });

    const result = await optimizeImage(file, codec);

    expect(result.main.size).toBeLessThanOrEqual(PHOTO_TARGET_BYTES);
    const mainQualities = encode.mock.calls.filter((call) => call[1] >= 400 && call[4] !== 0.8).map((call) => call[4]);
    expect(new Set(mainQualities).size).toBeGreaterThan(1);
  });

  it('un navigateur sans encodage WebP (le canvas rend du PNG) bascule sur du JPEG', async () => {
    const { codec } = fakeCodec({ webp: false });

    const result = await optimizeImage(file, codec);

    expect(result.format).toBe('jpg');
    expect(result.main.type).toBe('image/jpeg');
    expect(result.thumbnail.type).toBe('image/jpeg');
  });

  it('un fichier illisible (pas une image) : erreur « image illisible », rien n’est encodé', async () => {
    const { codec, encode } = fakeCodec({ decodeFails: true });

    await expect(optimizeImage(file, codec)).rejects.toBeInstanceOf(ImageReadError);
    expect(encode).not.toHaveBeenCalled();
  });

  it('une image qui reste trop lourde après toutes les réductions est refusée', async () => {
    const { codec } = fakeCodec({ bytesPerPixel: 50 });

    await expect(optimizeImage(file, codec)).rejects.toBeInstanceOf(ImageTooLargeError);
  });

  it('libère l’image décodée dans tous les cas (mémoire d’un téléphone)', async () => {
    const ok = fakeCodec();
    await optimizeImage(file, ok.codec);
    const failing = fakeCodec({ bytesPerPixel: 50 });
    await optimizeImage(file, failing.codec).catch(() => undefined);

    expect(ok.codec.release).toHaveBeenCalledTimes(1);
    expect(failing.codec.release).toHaveBeenCalledTimes(1);
  });
});
