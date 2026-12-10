import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import type { DbClient } from '@/lib/security/identity';
import { verifyPhotoBytes } from '../services/photo-rules';
import { registerPhoto } from '../services/register-photo';
import { createRecordingClient } from './recording-client';

// L'enregistrement final passe par le serveur (F7) : doublé ici, car ce test ne vérifie que le REFUS avant toute écriture.
const registry = { recordRestaurantPhoto: vi.fn(), setMenuPhoto: vi.fn() };

/*
 * Campagne d'attaque, constat F2 : une photo qui porte la position de la prise de vue (EXIF ou XMP) était acceptée si la
 * préparation faite par le navigateur était contournée. Le serveur la refuse, sans réencoder ni ajouter de bibliothèque.
 * Toutes les images sont fabriquées ici, avec des positions inventées.
 */

type Format = 'webp' | 'jpg';

const GPS = { IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '14/1 40/1 0/1' } };
const NO_GPS = { IFD0: { Copyright: 'Chez Awa' } };

async function photo(format: Format, exif?: Record<string, Record<string, string>>, width = 800, height = 600): Promise<Uint8Array> {
  const base = sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 60 } } });
  const encoded = format === 'webp' ? base.webp({ quality: 50 }) : base.jpeg({ quality: 60 });
  return new Uint8Array(await (exif ? encoded.withExif(exif) : encoded).toBuffer());
}

const text = (value: string) => new TextEncoder().encode(value);
const concat = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));

/** Insère un segment APP1 juste après le début d'un JPEG. */
function withApp1(jpeg: Uint8Array, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2;
  return concat(jpeg.subarray(0, 2), Uint8Array.from([0xff, 0xe1, length >> 8, length & 0xff]), payload, jpeg.subarray(2));
}

/** Ajoute un bloc à la fin d'un WebP et met à jour la taille annoncée par le conteneur. */
function withChunk(webp: Uint8Array, name: string, payload: Uint8Array): Uint8Array {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(payload.length);
  const result = concat(webp, text(name), size, payload, new Uint8Array(payload.length % 2));
  new DataView(result.buffer).setUint32(4, result.length - 8, true);
  return result;
}

/** EXIF « gros-boutiste » écrit à la main : un seul champ, le renvoi vers le répertoire GPS (vide). */
const BIG_ENDIAN_GPS = Uint8Array.from([
  0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // « MM », 42, premier répertoire à l'octet 8
  0x00, 0x01, // un champ
  0x88, 0x25, 0x00, 0x04, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x1a, // GPSInfo, entier long
  0x00, 0x00, 0x00, 0x00, // pas de répertoire suivant
  0x00, 0x00, // répertoire GPS vide
]);

const exifPayload = (tiff: Uint8Array) => concat(text('Exif\u0000\u0000'), tiff);
const xmpPayload = (attributes: string) =>
  text(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:Description ${attributes}/></x:xmpmeta>`);
const xmpSegment = (attributes: string) => concat(text('http://ns.adobe.com/xap/1.0/\u0000'), xmpPayload(attributes));

const REFUSED = { ok: false, code: 'private_metadata' };
const main = (bytes: Uint8Array, format: Format) => verifyPhotoBytes(bytes, { kind: 'main', format });

describe('une photo qui montre sa position est refusée par le serveur', () => {
  it.each(['jpg', 'webp'] as const)('%s : position GPS écrite dans l’EXIF', async (format) => {
    expect(main(await photo(format, GPS), format)).toEqual(REFUSED);
  });

  it('miniature et photo carrée de menu : même refus', async () => {
    const thumbnail = await photo('webp', GPS, 300, 200);
    const square = await photo('jpg', GPS, 400, 400);

    expect(verifyPhotoBytes(thumbnail, { kind: 'thumbnail', format: 'webp' })).toEqual(REFUSED);
    expect(verifyPhotoBytes(square, { kind: 'main', format: 'jpg', square: true })).toEqual(REFUSED);
  });

  it('EXIF écrit dans l’autre ordre d’octets', async () => {
    expect(main(withApp1(await photo('jpg'), exifPayload(BIG_ENDIAN_GPS)), 'jpg')).toEqual(REFUSED);
  });

  it('bloc EXIF d’un WebP sans le préfixe habituel', async () => {
    expect(main(withChunk(await photo('webp'), 'EXIF', BIG_ENDIAN_GPS), 'webp')).toEqual(REFUSED);
  });

  it('position écrite en XMP, en JPEG comme en WebP', async () => {
    const attributes = 'exif:GPSLatitude="14,40.0N" exif:GPSLongitude="17,26.0W"';

    expect(main(withApp1(await photo('jpg'), xmpSegment(attributes)), 'jpg')).toEqual(REFUSED);
    expect(main(withChunk(await photo('webp'), 'XMP ', xmpPayload(attributes)), 'webp')).toEqual(REFUSED);
  });

  it('un second cliché ajouté après la fin du fichier est examiné aussi', async () => {
    expect(main(concat(await photo('jpg'), await photo('jpg', GPS)), 'jpg')).toEqual(REFUSED);
  });

  it('un bloc EXIF illisible est refusé : dans le doute, on ne publie pas', async () => {
    const broken = Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 0x00, 0xff, 0xff, 0xff]);

    expect(main(withApp1(await photo('jpg'), exifPayload(broken)), 'jpg')).toEqual(REFUSED);
    expect(main(withApp1(await photo('jpg'), exifPayload(text('rien'))), 'jpg')).toEqual(REFUSED);
  });

  it('un fichier fait pour occuper le serveur (blocs en trop, répertoire démesuré) est refusé sans être tout lu', async () => {
    // « MM », 42, répertoire à l'octet 8, aucun champ : un bloc en règle, répété neuf fois.
    const empty = Uint8Array.from([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    let repeated = await photo('jpg');
    for (let i = 0; i < 9; i += 1) repeated = withApp1(repeated, exifPayload(empty));
    // Répertoire de 60 000 champs, ajouté après la fin du fichier.
    const huge = new Uint8Array(10 + 60_000 * 12);
    huge.set([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0xea, 0x60]);

    expect(main(repeated, 'jpg')).toEqual(REFUSED);
    expect(main(concat(await photo('jpg'), exifPayload(huge)), 'jpg')).toEqual(REFUSED);
  });
});

describe('une photo sans position reste acceptée', () => {
  it.each(['jpg', 'webp'] as const)('%s : sans métadonnées, ou avec un EXIF sans position', async (format) => {
    expect(main(await photo(format), format)).toMatchObject({ ok: true });
    expect(main(await photo(format, NO_GPS), format)).toMatchObject({ ok: true });
  });

  it('XMP sans position', async () => {
    const bytes = withApp1(await photo('jpg'), xmpSegment('xmp:CreatorTool="Chez Awa"'));

    expect(main(bytes, 'jpg')).toMatchObject({ ok: true });
  });
});

describe('enregistrement d’une photo qui montre sa position', () => {
  const RESTAURANT = '33333333-3333-4333-8333-333333333333';
  const MAIN = `${RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
  const THUMB = `${RESTAURANT}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg`;

  it.each(['photo', 'miniature'] as const)('%s en cause : refus, les deux fichiers sont supprimés, rien n’est enregistré', async (which) => {
    const files: Record<string, Uint8Array> = {
      [MAIN]: await photo('jpg', which === 'photo' ? GPS : undefined),
      [THUMB]: await photo('jpg', which === 'miniature' ? GPS : undefined, 300, 200),
    };
    const env = createRecordingClient();
    const removed: string[] = [];
    env.storage.list.mockImplementation(async (folder: string, options: { search: string }) => {
      const file = files[`${folder}/${options.search}`];
      return { data: file ? [{ id: `objet-${folder}/${options.search}`, name: options.search, metadata: { size: file.length } }] : [], error: null };
    });
    env.storage.download.mockImplementation(async (path: string) => ({ data: new Blob([files[path] as BlobPart]), error: null }));
    env.storage.remove.mockImplementation(async (paths: string[]) => {
      removed.push(...paths);
      return { data: [], error: null };
    });
    env.outcomes['restaurant_photos.select'] = [{ data: [] }];

    const result = await registerPhoto(env.client as unknown as DbClient, {
      actorId: '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f',
      restaurantId: RESTAURANT,
      mainPath: MAIN,
      thumbnailPath: THUMB,
      altText: 'Chez Awa',
    }, registry);

    expect(result).toEqual(REFUSED);
    expect(removed.sort()).toEqual([MAIN, THUMB].sort());
    expect(env.callsTo('restaurant_photos', 'insert')).toHaveLength(0);
    expect(registry.recordRestaurantPhoto).not.toHaveBeenCalled();
    vi.clearAllMocks();
  });
});
