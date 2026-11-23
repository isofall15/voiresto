import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbClient } from '@/lib/security/identity';
import { registerPhoto } from '../services/register-photo';
import { createRecordingClient } from './recording-client';

const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const MAIN = `${RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
const THUMB = `${RESTAURANT}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
const input = { restaurantId: RESTAURANT, mainPath: MAIN, thumbnailPath: THUMB, altText: 'Chez Awa' };

let mainWebp: Uint8Array;
let thumbWebp: Uint8Array;

beforeAll(async () => {
  const make = async (width: number, height: number) =>
    new Uint8Array(
      await sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 60 } } })
        .webp({ quality: 50 })
        .toBuffer(),
    );
  mainWebp = await make(1200, 800);
  thumbWebp = await make(400, 267);
});

/** Stockage simulé : fichiers présents (octets), taille déclarée, téléchargements demandés et fichiers supprimés. */
function setup(files: Record<string, Uint8Array | { bytes: Uint8Array; declaredSize: number }>) {
  const env = createRecordingClient();
  const downloaded: string[] = [];
  const removed: string[] = [];
  const bytesOf = (path: string) => {
    const file = files[path];
    return file instanceof Uint8Array ? file : file?.bytes;
  };
  env.storage.list.mockImplementation(async (folder: string, options: { search: string }) => {
    const path = `${folder}/${options.search}`;
    const file = files[path];
    if (!file) return { data: [], error: null };
    const size = file instanceof Uint8Array ? file.length : file.declaredSize;
    return { data: [{ name: options.search, metadata: { size } }], error: null };
  });
  env.storage.download.mockImplementation(async (path: string) => {
    downloaded.push(path);
    const bytes = bytesOf(path);
    return bytes ? { data: new Blob([bytes as BlobPart]), error: null } : { data: null, error: { message: 'absent' } };
  });
  env.storage.remove.mockImplementation(async (paths: string[]) => {
    removed.push(...paths);
    return { data: [], error: null };
  });
  env.outcomes['restaurant_photos.select'] = [{ data: [] }];
  env.outcomes['restaurant_photos.insert'] = [{ data: { id: 'photo-1' } }];
  return { ...env, downloaded, removed, client: env.client as unknown as DbClient };
}

beforeEach(() => vi.clearAllMocks());

describe('registerPhoto : le serveur relit les fichiers avant d’enregistrer', () => {
  it('une photo valide est enregistrée : type, dimensions et poids lus dans le fichier, première photo = principale', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });

    const result = await registerPhoto(env.client, input);

    expect(result).toEqual({ ok: true, photoId: 'photo-1' });
    expect(env.callsTo('restaurant_photos', 'insert')[0]?.payload).toEqual({
      restaurant_id: RESTAURANT,
      storage_path: MAIN,
      thumbnail_path: THUMB,
      position: 0,
      is_primary: true,
      alt_text: 'Chez Awa',
      content_type: 'image/webp',
      width: 1200,
      height: 800,
      byte_size: mainWebp.length,
    });
    expect(env.removed).toEqual([]);
  });

  it('la photo suivante prend la position suivante et n’est pas principale', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    env.outcomes['restaurant_photos.select'] = [{ data: [{ position: 0, is_primary: true }, { position: 3, is_primary: false }] }];

    await registerPhoto(env.client, input);

    expect(env.callsTo('restaurant_photos', 'insert')[0]?.payload).toMatchObject({ position: 4, is_primary: false });
  });

  it('un exécutable renommé en .jpg est refusé et les DEUX fichiers sont supprimés du stockage', async () => {
    const exe = new Uint8Array(4096);
    exe.set([0x4d, 0x5a, 0x90, 0x00]);
    const jpgMain = `${RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
    const env = setup({ [jpgMain]: exe, [THUMB]: thumbWebp });

    const result = await registerPhoto(env.client, { ...input, mainPath: jpgMain });

    expect(result).toEqual({ ok: false, code: 'unsupported_type' });
    expect(env.removed.sort()).toEqual([jpgMain, THUMB].sort());
    expect(env.callsTo('restaurant_photos', 'insert')).toHaveLength(0);
  });

  it('un fichier trop lourd est refusé d’après sa taille déclarée, SANS être téléchargé, puis supprimé', async () => {
    const env = setup({ [MAIN]: { bytes: mainWebp, declaredSize: 4 * 1024 * 1024 }, [THUMB]: thumbWebp });

    const result = await registerPhoto(env.client, input);

    expect(result).toEqual({ ok: false, code: 'too_large' });
    expect(env.downloaded).toEqual([]);
    expect(env.removed.sort()).toEqual([MAIN, THUMB].sort());
    expect(env.callsTo('restaurant_photos', 'insert')).toHaveLength(0);
  });

  it('une miniature invalide invalide aussi la photo : tout est supprimé', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: new TextEncoder().encode('<html>pas une image</html>') });

    const result = await registerPhoto(env.client, input);

    expect(result).toEqual({ ok: false, code: 'unsupported_type' });
    expect(env.removed.sort()).toEqual([MAIN, THUMB].sort());
  });

  it('une photo plus large que 1 200 px est refusée', async () => {
    const wide = new Uint8Array(await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#fff' } }).webp().toBuffer());
    const env = setup({ [MAIN]: wide, [THUMB]: thumbWebp });

    expect(await registerPhoto(env.client, input)).toEqual({ ok: false, code: 'invalid_dimensions' });
    expect(env.removed).toHaveLength(2);
  });

  it('un fichier jamais envoyé : « missing_file », rien n’est enregistré', async () => {
    const env = setup({ [MAIN]: mainWebp });

    expect(await registerPhoto(env.client, input)).toEqual({ ok: false, code: 'missing_file' });
    expect(env.callsTo('restaurant_photos', 'insert')).toHaveLength(0);
  });

  it('huit photos existent déjà : refus et suppression des fichiers envoyés, sans les relire', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    env.outcomes['restaurant_photos.select'] = [
      { data: Array.from({ length: 8 }, (_, position) => ({ position, is_primary: position === 0 })) },
    ];

    const result = await registerPhoto(env.client, input);

    expect(result).toEqual({ ok: false, code: 'limit_reached' });
    expect(env.downloaded).toEqual([]);
    expect(env.removed.sort()).toEqual([MAIN, THUMB].sort());
  });

  it('la limite de la base (envois simultanés) est signalée comme « limit_reached » et les fichiers sont supprimés', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    env.outcomes['restaurant_photos.insert'] = [{ error: { code: '23514', message: 'Limite atteinte' } }];

    expect(await registerPhoto(env.client, input)).toEqual({ ok: false, code: 'limit_reached' });
    expect(env.removed).toHaveLength(2);
  });

  it('deux premiers envois simultanés : le perdant se réécrit sans être principal', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    env.outcomes['restaurant_photos.insert'] = [
      { error: { code: '23505', message: 'restaurant_photos_one_primary_key' } },
      { data: { id: 'photo-2' } },
    ];

    expect(await registerPhoto(env.client, input)).toEqual({ ok: true, photoId: 'photo-2' });
    const inserts = env.callsTo('restaurant_photos', 'insert').map((call) => (call.payload as { is_primary: boolean }).is_primary);
    expect(inserts).toEqual([true, false]);
  });

  it('une erreur inattendue de la base supprime aussi les fichiers puis remonte', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    env.outcomes['restaurant_photos.insert'] = [{ error: { code: 'XX000', message: 'boom' } }];

    await expect(registerPhoto(env.client, input)).rejects.toThrow('code XX000');
    expect(env.removed).toHaveLength(2);
  });
});
