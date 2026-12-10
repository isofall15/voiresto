import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenError } from '@/lib/security/errors';
import type { DbClient } from '@/lib/security/identity';
import { registerPhoto } from '../services/register-photo';
import { createRecordingClient } from './recording-client';

// F7 : la ligne de la photo est écrite par le serveur seul (fonction de la base réservée à la clé de service). Le registre est
// transmis au service, doublé ici : la LOGIQUE du serveur est testée sans base ; le comportement réel de la fonction est
// vérifié par pgTAP (43) et par les tests d'intégration.
const registry = { recordRestaurantPhoto: vi.fn(), setMenuPhoto: vi.fn() };

const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const MAIN = `${RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
const THUMB = `${RESTAURANT}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
const ACTOR = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const input = { actorId: ACTOR, restaurantId: RESTAURANT, mainPath: MAIN, thumbnailPath: THUMB, altText: 'Chez Awa' };
/** Identifiant d'objet que le stockage donne à un fichier (il change si le fichier est supprimé puis redéposé). */
const objectIdOf = (path: string) => `objet-${path}`;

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
    return { data: [{ id: objectIdOf(path), name: options.search, metadata: { size } }], error: null };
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
  return { ...env, downloaded, removed, client: env.client as unknown as DbClient };
}

beforeEach(() => {
  vi.clearAllMocks();
  registry.recordRestaurantPhoto.mockResolvedValue({ ok: true, photoId: 'photo-1' });
});

describe('registerPhoto : le serveur relit les fichiers avant d’enregistrer', () => {
  it('une photo valide est enregistrée par le serveur : type, dimensions et poids LUS dans le fichier, identifiants d’objet relus', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });

    const result = await registerPhoto(env.client, input, registry);

    expect(result).toEqual({ ok: true, photoId: 'photo-1' });
    expect(registry.recordRestaurantPhoto).toHaveBeenCalledTimes(1);
    expect(registry.recordRestaurantPhoto).toHaveBeenCalledWith({
      actorId: ACTOR,
      restaurantId: RESTAURANT,
      main: { path: MAIN, objectId: objectIdOf(MAIN) },
      thumbnail: { path: THUMB, objectId: objectIdOf(THUMB) },
      altText: 'Chez Awa',
      contentType: 'image/webp',
      width: 1200,
      height: 800,
      byteSize: mainWebp.length,
    });
    // Le propriétaire n'écrit plus la ligne lui-même : aucune insertion avec son client.
    expect(env.callsTo('restaurant_photos', 'insert')).toHaveLength(0);
    expect(env.removed).toEqual([]);
  });

  it('la position et la photo principale ne sont plus décidées par l’application : la base les fixe sous verrou', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    env.outcomes['restaurant_photos.select'] = [{ data: [{ id: 'a' }, { id: 'b' }] }];

    await registerPhoto(env.client, input, registry);

    const sent = registry.recordRestaurantPhoto.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('position');
    expect(sent).not.toHaveProperty('isPrimary');
  });

  it('un exécutable renommé en .jpg est refusé et les DEUX fichiers sont supprimés du stockage', async () => {
    const exe = new Uint8Array(4096);
    exe.set([0x4d, 0x5a, 0x90, 0x00]);
    const jpgMain = `${RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
    const env = setup({ [jpgMain]: exe, [THUMB]: thumbWebp });

    const result = await registerPhoto(env.client, { ...input, mainPath: jpgMain }, registry);

    expect(result).toEqual({ ok: false, code: 'unsupported_type' });
    expect(env.removed.sort()).toEqual([jpgMain, THUMB].sort());
    expect(registry.recordRestaurantPhoto).not.toHaveBeenCalled();
  });

  it('un fichier trop lourd est refusé d’après sa taille déclarée, SANS être téléchargé, puis supprimé', async () => {
    const env = setup({ [MAIN]: { bytes: mainWebp, declaredSize: 4 * 1024 * 1024 }, [THUMB]: thumbWebp });

    const result = await registerPhoto(env.client, input, registry);

    expect(result).toEqual({ ok: false, code: 'too_large' });
    expect(env.downloaded).toEqual([]);
    expect(env.removed.sort()).toEqual([MAIN, THUMB].sort());
    expect(registry.recordRestaurantPhoto).not.toHaveBeenCalled();
  });

  it('une miniature invalide invalide aussi la photo : tout est supprimé', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: new TextEncoder().encode('<html>pas une image</html>') });

    const result = await registerPhoto(env.client, input, registry);

    expect(result).toEqual({ ok: false, code: 'unsupported_type' });
    expect(env.removed.sort()).toEqual([MAIN, THUMB].sort());
  });

  it('une photo plus large que 1 200 px est refusée', async () => {
    const wide = new Uint8Array(await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#fff' } }).webp().toBuffer());
    const env = setup({ [MAIN]: wide, [THUMB]: thumbWebp });

    expect(await registerPhoto(env.client, input, registry)).toEqual({ ok: false, code: 'invalid_dimensions' });
    expect(env.removed).toHaveLength(2);
  });

  it('un fichier jamais envoyé : « missing_file », rien n’est enregistré', async () => {
    const env = setup({ [MAIN]: mainWebp });

    expect(await registerPhoto(env.client, input, registry)).toEqual({ ok: false, code: 'missing_file' });
    expect(registry.recordRestaurantPhoto).not.toHaveBeenCalled();
  });

  it('huit photos existent déjà : refus et suppression des fichiers envoyés, sans les relire', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    env.outcomes['restaurant_photos.select'] = [
      { data: Array.from({ length: 8 }, (_, position) => ({ position, is_primary: position === 0 })) },
    ];

    const result = await registerPhoto(env.client, input, registry);

    expect(result).toEqual({ ok: false, code: 'limit_reached' });
    expect(env.downloaded).toEqual([]);
    expect(env.removed.sort()).toEqual([MAIN, THUMB].sort());
  });

  it('la limite de la base (envois simultanés) est signalée comme « limit_reached » et les fichiers sont supprimés', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    registry.recordRestaurantPhoto.mockResolvedValue({ ok: false, code: 'limit_reached' });

    expect(await registerPhoto(env.client, input, registry)).toEqual({ ok: false, code: 'limit_reached' });
    expect(env.removed).toHaveLength(2);
  });

  it('un fichier remplacé entre la relecture et l’enregistrement (identifiant d’objet différent) est refusé et supprimé', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    registry.recordRestaurantPhoto.mockResolvedValue({ ok: false, code: 'missing_file' });

    expect(await registerPhoto(env.client, input, registry)).toEqual({ ok: false, code: 'missing_file' });
    expect(env.removed.sort()).toEqual([MAIN, THUMB].sort());
  });

  it('un restaurant suspendu ou archivé entre-temps : « interdit » (jamais le détail), les fichiers sont supprimés', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    registry.recordRestaurantPhoto.mockResolvedValue({ ok: false, code: 'forbidden' });

    await expect(registerPhoto(env.client, input, registry)).rejects.toBeInstanceOf(ForbiddenError);
    expect(env.removed.sort()).toEqual([MAIN, THUMB].sort());
  });

  it('une erreur inattendue de la base supprime aussi les fichiers puis remonte', async () => {
    const env = setup({ [MAIN]: mainWebp, [THUMB]: thumbWebp });
    registry.recordRestaurantPhoto.mockRejectedValue(new Error('Enregistrement impossible (code XX000)'));

    await expect(registerPhoto(env.client, input, registry)).rejects.toThrow('code XX000');
    expect(env.removed).toHaveLength(2);
  });
});
