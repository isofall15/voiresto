import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '@/lib/security/errors';
import { MemoryRateLimiter, RATE_LIMIT_RULES, type RateLimiter } from '@/lib/security/rate-limit';
import { decodePhotoSlot } from '../services/photo-slot';
import { createRecordingClient } from './recording-client';

vi.mock('server-only', () => ({}));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const PHOTO_A = '55555555-5555-4555-8555-555555555551';
const PHOTO_B = '55555555-5555-4555-8555-555555555552';
const PHOTO_C = '55555555-5555-4555-8555-555555555553';
const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => HMAC_KEY,
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({
    requestId: 'req_essai',
    ip: '41.82.10.5',
    ipHash: 'b'.repeat(64),
    origin: null,
    fetchSite: null,
  }),
}));

let env = createRecordingClient();
const requireUser = vi.fn();
const assertRestaurantOwnership = vi.fn();
vi.mock('@/lib/security/guards', () => ({
  requireUser,
  requireRole: vi.fn(),
  requirePermission: vi.fn(),
  assertRestaurantOwnership,
}));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

// F7 : l'enregistrement final est écrit par le serveur (registre transmis par l'action), doublé ici.
vi.mock('../services/photo-registry', () => ({ serverPhotoRegistry: { recordRestaurantPhoto: vi.fn(), setMenuPhoto: vi.fn() } }));

const registerPhoto = vi.fn();
vi.mock('../services/register-photo', () => ({ RESTAURANT_PHOTOS_BUCKET: 'restaurant-photos', registerPhoto }));

const { prepareRestaurantPhotoUploadAction, registerRestaurantPhotoAction } = await import('../actions/upload-photos');
const { setPrimaryRestaurantPhotoAction, reorderRestaurantPhotosAction, deleteRestaurantPhotoAction } = await import(
  '../actions/manage-photos'
);

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  env = createRecordingClient();
  requireUser.mockReset().mockImplementation(async () => ({ userId: USER_ID, roles: ['restaurateur'], supabase: env.client }));
  assertRestaurantOwnership.mockReset().mockResolvedValue(undefined);
  auditLog.mockReset().mockResolvedValue(true);
  registerPhoto.mockReset();
});

describe('prepareRestaurantPhotoUploadAction : noms générés par le serveur', () => {
  it('rend, pour chaque image, deux chemins du dossier du restaurant, deux jetons d’envoi et un emplacement signé', async () => {
    env.outcomes['restaurant_photos.select'] = [{ count: 2 }];

    const result = await prepareRestaurantPhotoUploadAction({
      restaurantId: RESTAURANT,
      files: [{ format: 'webp' }, { format: 'jpg' }],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.slots).toHaveLength(2);
    const [first, second] = result.data.slots;
    expect(first?.main.path).toMatch(new RegExp(`^${RESTAURANT}/[0-9a-f-]{36}\\.webp$`));
    expect(second?.main.path).toMatch(/\.jpg$/);
    expect(first?.main.token).toBeTruthy();
    // L'emplacement signé ne vaut que pour CE restaurant et ces chemins.
    expect(decodePhotoSlot(first?.slot ?? '', HMAC_KEY, Date.now())).toEqual({
      restaurantId: RESTAURANT,
      mainPath: first?.main.path,
      thumbnailPath: first?.thumbnail.path,
    });
    expect(assertRestaurantOwnership).toHaveBeenCalledWith(expect.anything(), RESTAURANT);
    // Les autorisations d'envoi sont demandées avec le client de l'UTILISATEUR (RLS du stockage).
    expect(env.storage.createSignedUploadUrl).toHaveBeenCalledTimes(4);
  });

  it('refuse un dépassement de huit photos (existantes + nouvelles) sans rien préparer', async () => {
    env.outcomes['restaurant_photos.select'] = [{ count: 7 }];

    const result = await prepareRestaurantPhotoUploadAction({
      restaurantId: RESTAURANT,
      files: [{ format: 'webp' }, { format: 'webp' }],
    });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { files: ['limit_reached'] } } });
    expect(env.storage.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('plus de huit fichiers dans une demande : refusé par le schéma', async () => {
    const result = await prepareRestaurantPhotoUploadAction({
      restaurantId: RESTAURANT,
      files: Array.from({ length: 9 }, () => ({ format: 'webp' })),
    });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it.each([
    [{ restaurantId: RESTAURANT, files: [{ format: 'png' }] }],
    [{ restaurantId: RESTAURANT, files: [{ format: 'webp', name: '../../etc/passwd' }] }],
    [{ restaurantId: RESTAURANT, files: [{ format: 'webp', path: `${RESTAURANT}/x.webp` }] }],
    [{ restaurantId: RESTAURANT, files: [{ format: 'webp' }], ownerId: USER_ID }],
    [{ restaurantId: RESTAURANT, files: [] }],
    [{ restaurantId: 'pas-un-uuid', files: [{ format: 'webp' }] }],
  ])('le navigateur ne choisit jamais un nom, un chemin ni un propriétaire : %j est refusé', async (input) => {
    const result = await prepareRestaurantPhotoUploadAction(input);

    expect(result).toMatchObject({ ok: false });
    expect(env.storage.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('le restaurant d’un autre : « introuvable », aucune autorisation d’envoi', async () => {
    assertRestaurantOwnership.mockRejectedValue(new NotFoundError('introuvable'));

    const result = await prepareRestaurantPhotoUploadAction({ restaurantId: RESTAURANT, files: [{ format: 'webp' }] });

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.storage.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('le stockage refuse (restaurant suspendu ou archivé) : « interdit », sans détail', async () => {
    env.outcomes['restaurant_photos.select'] = [{ count: 0 }];
    env.storage.createSignedUploadUrl.mockResolvedValue({ data: null, error: { message: 'new row violates row-level security policy' } });

    const result = await prepareRestaurantPhotoUploadAction({ restaurantId: RESTAURANT, files: [{ format: 'webp' }] });

    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(JSON.stringify(result)).not.toContain('row-level');
  });

  it('limitation de débit des téléversements : vingt préparations par heure, la vingt-et-unième est refusée', async () => {
    expect(RATE_LIMIT_RULES.upload).toMatchObject({ limit: 20, windowSeconds: 3600, failureMode: 'closed' });
    env.outcomes['restaurant_photos.select'] = [{ count: 0 }];

    const results = [];
    for (let i = 0; i < 21; i++) {
      results.push(await prepareRestaurantPhotoUploadAction({ restaurantId: RESTAURANT, files: [{ format: 'webp' }] }));
    }

    expect(results.slice(0, 20).every((result) => result.ok)).toBe(true);
    expect(results[20]).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
  });
});

describe('registerRestaurantPhotoAction : enregistrement', () => {
  const goodSlot = async () => {
    env.outcomes['restaurant_photos.select'] = [{ count: 0 }];
    const prepared = await prepareRestaurantPhotoUploadAction({ restaurantId: RESTAURANT, files: [{ format: 'webp' }] });
    if (!prepared.ok) throw new Error('préparation impossible');
    return prepared.data.slots[0]!;
  };

  it('relit les fichiers par le service d’enregistrement, avec le nom du restaurant comme texte alternatif', async () => {
    const slot = await goodSlot();
    env.outcomes['restaurants.select'] = [{ data: { name: 'Chez Awa' } }];
    registerPhoto.mockResolvedValue({ ok: true, photoId: 'photo-1' });

    const result = await registerRestaurantPhotoAction({ restaurantId: RESTAURANT, slot: slot.slot });

    expect(result).toEqual({ ok: true, data: { photoId: 'photo-1' } });
    expect(registerPhoto).toHaveBeenCalledWith(
      expect.anything(),
      {
        actorId: USER_ID,
        restaurantId: RESTAURANT,
        mainPath: slot.main.path,
        thumbnailPath: slot.thumbnail.path,
        altText: 'Chez Awa',
      },
      expect.anything(),
    );
  });

  it('un fichier invalide est refusé avec son code (jamais le détail) : « unsupported_type », « too_large »...', async () => {
    const slot = await goodSlot();
    env.outcomes['restaurants.select'] = [{ data: { name: 'Chez Awa' } }];
    registerPhoto.mockResolvedValue({ ok: false, code: 'unsupported_type' });

    const result = await registerRestaurantPhotoAction({ restaurantId: RESTAURANT, slot: slot.slot });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { file: ['unsupported_type'] } } });
  });

  it.each([
    ['un emplacement falsifié', 'pas-un-emplacement.signature'],
    ['un emplacement vide de sens', 'x'],
  ])('%s est refusé : aucun fichier n’est lu', async (_name, slot) => {
    const result = await registerRestaurantPhotoAction({ restaurantId: RESTAURANT, slot });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { slot: ['invalid_slot'] } } });
    expect(registerPhoto).not.toHaveBeenCalled();
  });

  it('un emplacement préparé pour un autre restaurant est refusé', async () => {
    const slot = await goodSlot();
    const other = '44444444-4444-4444-8444-444444444444';

    const result = await registerRestaurantPhotoAction({ restaurantId: other, slot: slot.slot });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { slot: ['invalid_slot'] } } });
    expect(registerPhoto).not.toHaveBeenCalled();
  });

  it('le navigateur n’envoie ni chemin ni nom de fichier : tout champ supplémentaire est refusé', async () => {
    const slot = await goodSlot();

    for (const extra of [{ path: `${RESTAURANT}/x.webp` }, { storagePath: 'x' }, { altText: 'x' }]) {
      const result = await registerRestaurantPhotoAction({ restaurantId: RESTAURANT, slot: slot.slot, ...extra });
      expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
    expect(registerPhoto).not.toHaveBeenCalled();
  });
});

describe('photo principale, ordre et suppression', () => {
  it('photo principale : vérifie la photo dans CE restaurant, retire l’ancienne puis désigne la nouvelle', async () => {
    env.outcomes['restaurant_photos.select'] = [{ data: { id: PHOTO_B } }];

    const result = await setPrimaryRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO_B });

    expect(result).toEqual({ ok: true, data: { photoId: PHOTO_B } });
    const updates = env.callsTo('restaurant_photos', 'update');
    expect(updates.map((call) => call.payload)).toEqual([{ is_primary: false }, { is_primary: true }]);
    expect(updates[1]?.filters).toEqual([['id', PHOTO_B], ['restaurant_id', RESTAURANT]]);
  });

  it('une photo d’un autre restaurant : « introuvable », rien n’est modifié', async () => {
    env.outcomes['restaurant_photos.select'] = [{ data: null }];

    const result = await setPrimaryRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO_B });

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.callsTo('restaurant_photos', 'update')).toHaveLength(0);
  });

  it('réordonnancement : numérote les positions dans l’ordre reçu', async () => {
    env.outcomes['restaurant_photos.select'] = [{ data: [{ id: PHOTO_A }, { id: PHOTO_B }, { id: PHOTO_C }] }];

    const result = await reorderRestaurantPhotosAction({ restaurantId: RESTAURANT, photoIds: [PHOTO_C, PHOTO_A, PHOTO_B] });

    expect(result).toEqual({ ok: true, data: { count: 3 } });
    const updates = env.callsTo('restaurant_photos', 'update');
    expect(updates.map((call) => [call.payload, call.filters[0]])).toEqual([
      [{ position: 0 }, ['id', PHOTO_C]],
      [{ position: 1 }, ['id', PHOTO_A]],
      [{ position: 2 }, ['id', PHOTO_B]],
    ]);
  });

  it.each([
    ['une photo en moins', [PHOTO_A, PHOTO_B]],
    ['une photo inconnue', [PHOTO_A, PHOTO_B, '55555555-5555-4555-8555-555555555599']],
    ['une photo en double', [PHOTO_A, PHOTO_A, PHOTO_B]],
  ])('réordonnancement avec %s : refusé, rien n’est écrit', async (_name, photoIds) => {
    env.outcomes['restaurant_photos.select'] = [{ data: [{ id: PHOTO_A }, { id: PHOTO_B }, { id: PHOTO_C }] }];

    const result = await reorderRestaurantPhotosAction({ restaurantId: RESTAURANT, photoIds });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(env.callsTo('restaurant_photos', 'update')).toHaveLength(0);
  });

  it('suppression : efface la ligne puis les deux fichiers, et consigne l’opération dans l’audit', async () => {
    env.outcomes['restaurant_photos.select'] = [
      { data: { storage_path: `${RESTAURANT}/a.webp`, thumbnail_path: `${RESTAURANT}/b.webp`, is_primary: false } },
    ];
    env.outcomes['restaurant_photos.delete'] = [{ data: [{ id: PHOTO_B }] }];

    const result = await deleteRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO_B });

    expect(result).toEqual({ ok: true, data: { photoId: PHOTO_B } });
    expect(env.callsTo('restaurant_photos', 'delete')[0]?.filters).toEqual([['id', PHOTO_B], ['restaurant_id', RESTAURANT]]);
    expect(env.storage.remove).toHaveBeenCalledWith([`${RESTAURANT}/a.webp`, `${RESTAURANT}/b.webp`]);
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'restaurant_photo.delete', resourceType: 'restaurant_photo', resourceId: PHOTO_B, actorId: USER_ID }),
    );
  });

  it('supprimer la photo principale désigne la première photo restante', async () => {
    env.outcomes['restaurant_photos.select'] = [
      { data: { storage_path: `${RESTAURANT}/a.webp`, thumbnail_path: null, is_primary: true } },
      { data: { id: PHOTO_A } },
    ];
    env.outcomes['restaurant_photos.delete'] = [{ data: [{ id: PHOTO_B }] }];

    await deleteRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO_B });

    expect(env.callsTo('restaurant_photos', 'update')[0]?.payload).toEqual({ is_primary: true });
    expect(env.storage.remove).toHaveBeenCalledWith([`${RESTAURANT}/a.webp`]);
  });

  it('une photo introuvable : « introuvable », aucun fichier supprimé', async () => {
    env.outcomes['restaurant_photos.select'] = [{ data: null }];

    const result = await deleteRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO_B });

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.storage.remove).not.toHaveBeenCalled();
  });

  it('le restaurant d’un autre : « introuvable » avant toute lecture ou suppression', async () => {
    assertRestaurantOwnership.mockRejectedValue(new NotFoundError('introuvable'));

    for (const action of [
      () => setPrimaryRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO_B }),
      () => reorderRestaurantPhotosAction({ restaurantId: RESTAURANT, photoIds: [PHOTO_A] }),
      () => deleteRestaurantPhotoAction({ restaurantId: RESTAURANT, photoId: PHOTO_B }),
    ]) {
      expect(await action()).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    }
    expect(env.calls).toHaveLength(0);
    expect(env.storage.remove).not.toHaveBeenCalled();
  });
});
