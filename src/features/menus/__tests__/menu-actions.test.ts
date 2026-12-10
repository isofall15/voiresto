import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRecordingClient } from '@/features/restaurant-photos/__tests__/recording-client';
import { ForbiddenError, NotFoundError } from '@/lib/security/errors';
import { MemoryRateLimiter, RATE_LIMIT_RULES, type RateLimiter } from '@/lib/security/rate-limit';
import type { DbClient } from '@/lib/security/identity';

vi.mock('server-only', () => ({}));

// F7 : la photo d'un menu est écrite par le serveur (fonction de la base réservée à la clé de service) ; doublé ici. Le
// comportement réel de la fonction est vérifié par pgTAP (43) et par les tests d'intégration.
const registry = vi.hoisted(() => ({ recordRestaurantPhoto: vi.fn(), setMenuPhoto: vi.fn() }));
vi.mock('@/features/restaurant-photos/services/photo-registry', () => ({ serverPhotoRegistry: registry }));

const USER_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const CATEGORY = '44444444-4444-4444-8444-444444444444';
const OTHER_CATEGORY = '44444444-4444-4444-8444-444444444445';
const MENU = '55555555-5555-4555-8555-555555555555';
const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';

let limiter: RateLimiter = new MemoryRateLimiter();
vi.mock('@/lib/security/services', () => ({
  getHmacKey: () => HMAC_KEY,
  getRateLimiter: () => limiter,
  getRequestContext: async () => ({ requestId: 'req_essai', ip: '41.82.10.5', ipHash: 'b'.repeat(64), origin: null, fetchSite: null }),
}));

let env = createRecordingClient();
const requireUser = vi.fn();
const assertRestaurantOwnership = vi.fn();
vi.mock('@/lib/security/guards', () => ({ requireUser, requireRole: vi.fn(), requirePermission: vi.fn(), assertRestaurantOwnership }));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const { updateMenuCategoryAction } = await import('../actions/menu-category');
const { createMenuAction, updateMenuAction, setMenuActiveAction, reorderMenusAction, deleteMenuAction } = await import('../actions/menu-crud');
const { prepareMenuPhotoUploadAction, registerMenuPhotoAction, removeMenuPhotoAction } = await import('../actions/menu-photo');
const { decodeMenuSlot } = await import('../services/menu-photo');

const category = { restaurantId: RESTAURANT, categoryId: CATEGORY, startTime: '11:00', endTime: '15:00', isActive: true };
const menu = { restaurantId: RESTAURANT, categoryId: CATEGORY, name: 'Thiéboudienne', description: 'Riz', isActive: true };

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  env = createRecordingClient();
  requireUser.mockReset().mockImplementation(async () => ({ userId: USER_ID, roles: ['restaurateur'], supabase: env.client }));
  assertRestaurantOwnership.mockReset().mockResolvedValue(undefined);
  auditLog.mockReset().mockResolvedValue(true);
  registry.setMenuPhoto.mockReset().mockResolvedValue({ ok: true });
});

describe('updateMenuCategoryAction : horaires et activation', () => {
  beforeEach(() => {
    env.outcomes['menu_categories.select'] = [{ data: { id: CATEGORY } }];
    env.outcomes['menu_categories.update'] = [{ data: [{ id: CATEGORY }] }];
  });

  it('écrit début, fin et état sur la catégorie de CE restaurant, sous la RLS', async () => {
    const result = await updateMenuCategoryAction(category);

    expect(result).toEqual({ ok: true, data: { categoryId: CATEGORY } });
    expect(assertRestaurantOwnership).toHaveBeenCalledWith(expect.anything(), RESTAURANT);
    const [update] = env.callsTo('menu_categories', 'update');
    expect(update?.payload).toEqual({ start_time: '11:00', end_time: '15:00', is_active: true });
    expect(update?.filters).toEqual([['id', CATEGORY], ['restaurant_id', RESTAURANT]]);
  });

  it('une heure de fin antérieure au début (lendemain) est acceptée et écrite telle quelle', async () => {
    const result = await updateMenuCategoryAction({ ...category, startTime: '22:00', endTime: '02:00' });

    expect(result.ok).toBe(true);
    expect(env.callsTo('menu_categories', 'update')[0]?.payload).toMatchObject({ start_time: '22:00', end_time: '02:00' });
  });

  it('horaires invalides, égaux ou absents d’une catégorie active : refusés par le serveur, rien n’est écrit', async () => {
    for (const patch of [{ startTime: '25:00' }, { startTime: '11:00', endTime: '11:00' }, { startTime: null, endTime: null }, { startTime: '11:00', endTime: null, isActive: false }]) {
      const result = await updateMenuCategoryAction({ ...category, ...patch });
      expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
    expect(env.callsTo('menu_categories', 'update')).toHaveLength(0);
  });

  it('la catégorie d’un autre restaurant est « introuvable » : rien n’est modifié', async () => {
    env.outcomes['menu_categories.select'] = [{ data: null }];

    const result = await updateMenuCategoryAction(category);

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.callsTo('menu_categories', 'update')).toHaveLength(0);
  });

  it('le restaurant d’un autre : « introuvable » avant toute lecture', async () => {
    assertRestaurantOwnership.mockRejectedValue(new NotFoundError('introuvable'));

    const result = await updateMenuCategoryAction(category);

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.calls).toHaveLength(0);
  });

  it('restaurant suspendu ou archivé (la RLS ne modifie aucune ligne) : « interdit »', async () => {
    env.outcomes['menu_categories.update'] = [{ data: [] }];

    expect(await updateMenuCategoryAction(category)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('une règle de la base (23514) devient une erreur de validation, sans détail', async () => {
    env.outcomes['menu_categories.update'] = [{ error: { code: '23514', message: 'menu_categories_times_distinct_check' } }];

    const result = await updateMenuCategoryAction(category);

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(JSON.stringify(result)).not.toContain('menu_categories_times');
  });

  it.each(['kind', 'restaurant_id', 'position'])('un champ « %s » est refusé', async (name) => {
    expect(await updateMenuCategoryAction({ ...category, [name]: 'x' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
});

describe('createMenuAction : création et limite de quinze', () => {
  beforeEach(() => {
    env.outcomes['menu_categories.select'] = [{ data: { id: CATEGORY } }];
    env.outcomes['restaurant_menus.select'] = [{ count: 3, data: { position: 2 } }];
    env.outcomes['restaurant_menus.insert'] = [{ data: { id: MENU } }];
  });

  it('crée le menu dans CE restaurant, à la fin de la catégorie, sans champ réservé', async () => {
    const result = await createMenuAction(menu);

    expect(result).toEqual({ ok: true, data: { menuId: MENU } });
    expect(env.callsTo('restaurant_menus', 'insert')[0]?.payload).toEqual({
      restaurant_id: RESTAURANT,
      category_id: CATEGORY,
      name: 'Thiéboudienne',
      description: 'Riz',
      is_active: true,
      position: 3,
    });
  });

  it('QUINZE menus déjà présents : refusé avec un message clair, rien n’est écrit', async () => {
    env.outcomes['restaurant_menus.select'] = [{ count: 15 }];

    const result = await createMenuAction(menu);

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { categoryId: ['limit_reached'] } } });
    expect(env.callsTo('restaurant_menus', 'insert')).toHaveLength(0);
  });

  it('quatorze menus : le quinzième est accepté', async () => {
    env.outcomes['restaurant_menus.select'] = [{ count: 14, data: { position: 13 } }];

    expect(await createMenuAction(menu)).toMatchObject({ ok: true });
  });

  it('envois simultanés : la base refuse la seizième (23514) et l’erreur est la même', async () => {
    env.outcomes['restaurant_menus.select'] = [{ count: 14, data: { position: 13 } }];
    env.outcomes['restaurant_menus.insert'] = [{ error: { code: '23514', message: 'Limite atteinte : 15 menus au plus par catégorie.' } }];

    const result = await createMenuAction(menu);

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { categoryId: ['limit_reached'] } } });
  });

  it('la catégorie d’un autre restaurant est « introuvable »', async () => {
    env.outcomes['menu_categories.select'] = [{ data: null }];

    expect(await createMenuAction(menu)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.callsTo('restaurant_menus', 'insert')).toHaveLength(0);
  });

  it('la RLS refuse (restaurant suspendu ou archivé) : « interdit »', async () => {
    env.outcomes['restaurant_menus.insert'] = [{ error: { code: '42501', message: 'row-level security' } }];

    const result = await createMenuAction(menu);

    expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    expect(JSON.stringify(result)).not.toContain('row-level');
  });

  it('le restaurant d’un autre : « introuvable », rien n’est lu ni écrit', async () => {
    assertRestaurantOwnership.mockRejectedValue(new NotFoundError('introuvable'));

    expect(await createMenuAction(menu)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.calls).toHaveLength(0);
  });

  it('nom absent, HTML ou description trop longue : refusés avant toute écriture', async () => {
    for (const patch of [{ name: '' }, { name: '<b>x</b>' }, { description: 'a'.repeat(1001) }, { description: '<script>' }]) {
      expect(await createMenuAction({ ...menu, ...patch })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
    expect(env.callsTo('restaurant_menus', 'insert')).toHaveLength(0);
  });
});

describe('updateMenuAction : modification et changement de catégorie', () => {
  beforeEach(() => {
    env.outcomes['restaurant_menus.select'] = [{ data: { category_id: CATEGORY } }];
    env.outcomes['restaurant_menus.update'] = [{ data: [{ id: MENU }] }];
  });

  it('modifie le menu sans changer sa position quand la catégorie reste la même', async () => {
    const result = await updateMenuAction({ ...menu, menuId: MENU, name: 'Yassa' });

    expect(result).toEqual({ ok: true, data: { menuId: MENU } });
    const [update] = env.callsTo('restaurant_menus', 'update');
    expect(update?.payload).toEqual({ category_id: CATEGORY, name: 'Yassa', description: 'Riz', is_active: true });
    expect(update?.filters).toEqual([['id', MENU], ['restaurant_id', RESTAURANT]]);
  });

  it('changer de catégorie : la limite de la nouvelle catégorie s’applique (quinze : refusé)', async () => {
    env.outcomes['menu_categories.select'] = [{ data: { id: OTHER_CATEGORY } }];
    env.outcomes['restaurant_menus.select'] = [{ data: { category_id: CATEGORY } }, { count: 15 }];

    const result = await updateMenuAction({ ...menu, menuId: MENU, categoryId: OTHER_CATEGORY });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { categoryId: ['limit_reached'] } } });
    expect(env.callsTo('restaurant_menus', 'update')).toHaveLength(0);
  });

  it('un menu inconnu ou d’un autre restaurant est « introuvable »', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: null }];

    expect(await updateMenuAction({ ...menu, menuId: MENU })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('aucune ligne modifiée (restaurant suspendu ou archivé) : « interdit »', async () => {
    env.outcomes['restaurant_menus.update'] = [{ data: [] }];

    expect(await updateMenuAction({ ...menu, menuId: MENU })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });
});

describe('activation, ordre et suppression', () => {
  it('désactiver temporairement un menu : seul is_active change', async () => {
    env.outcomes['restaurant_menus.update'] = [{ data: [{ id: MENU }] }];

    const result = await setMenuActiveAction({ restaurantId: RESTAURANT, menuId: MENU, isActive: false });

    expect(result.ok).toBe(true);
    expect(env.callsTo('restaurant_menus', 'update')[0]?.payload).toEqual({ is_active: false });
  });

  it('désactiver un menu d’un autre restaurant : « introuvable »', async () => {
    env.outcomes['restaurant_menus.update'] = [{ data: [] }];

    expect(await setMenuActiveAction({ restaurantId: RESTAURANT, menuId: MENU, isActive: false })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('réordonnancement : numérote les positions dans l’ordre reçu, ensemble exact exigé', async () => {
    const [a, b, c] = ['66666666-6666-4666-8666-666666666661', '66666666-6666-4666-8666-666666666662', '66666666-6666-4666-8666-666666666663'] as [string, string, string];
    env.outcomes['restaurant_menus.select'] = [{ data: [{ id: a }, { id: b }, { id: c }] }];

    expect(await reorderMenusAction({ restaurantId: RESTAURANT, categoryId: CATEGORY, menuIds: [c, a, b] })).toEqual({ ok: true, data: { count: 3 } });
    expect(env.callsTo('restaurant_menus', 'update').map((call) => [call.payload, call.filters[0]])).toEqual([
      [{ position: 0 }, ['id', c]],
      [{ position: 1 }, ['id', a]],
      [{ position: 2 }, ['id', b]],
    ]);
  });

  it.each([
    ['un menu en moins', ['a', 'b']],
    ['un menu inconnu', ['a', 'b', 'z']],
  ])('réordonnancement avec %s : refusé, rien n’est écrit', async (_name, keys) => {
    const real = { a: '66666666-6666-4666-8666-666666666661', b: '66666666-6666-4666-8666-666666666662', c: '66666666-6666-4666-8666-666666666663', z: '66666666-6666-4666-8666-666666666699' } as Record<string, string>;
    env.outcomes['restaurant_menus.select'] = [{ data: [{ id: real.a }, { id: real.b }, { id: real.c }] }];

    const result = await reorderMenusAction({ restaurantId: RESTAURANT, categoryId: CATEGORY, menuIds: keys.map((key) => real[key] as string) });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(env.callsTo('restaurant_menus', 'update')).toHaveLength(0);
  });

  it('suppression : la ligne, puis les fichiers de la photo, et l’audit', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: { photo_path: `${RESTAURANT}/a.webp`, thumbnail_path: `${RESTAURANT}/b.webp` } }];
    env.outcomes['restaurant_menus.delete'] = [{ data: [{ id: MENU }] }];

    const result = await deleteMenuAction({ restaurantId: RESTAURANT, menuId: MENU });

    expect(result).toEqual({ ok: true, data: { menuId: MENU } });
    expect(env.callsTo('restaurant_menus', 'delete')[0]?.filters).toEqual([['id', MENU], ['restaurant_id', RESTAURANT]]);
    expect(env.storage.remove).toHaveBeenCalledWith([`${RESTAURANT}/a.webp`, `${RESTAURANT}/b.webp`]);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'menu.delete', resourceType: 'menu', resourceId: MENU, actorId: USER_ID, outcome: 'success' }));
  });

  it('suppression d’un menu sans photo : aucun fichier à effacer', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: { photo_path: null, thumbnail_path: null } }];
    env.outcomes['restaurant_menus.delete'] = [{ data: [{ id: MENU }] }];

    await deleteMenuAction({ restaurantId: RESTAURANT, menuId: MENU });

    expect(env.storage.remove).not.toHaveBeenCalled();
  });

  it('un menu d’un autre restaurant : « introuvable », rien n’est supprimé, le refus est consigné', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: null }];

    const result = await deleteMenuAction({ restaurantId: RESTAURANT, menuId: MENU });

    expect(result).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.callsTo('restaurant_menus', 'delete')).toHaveLength(0);
    expect(env.storage.remove).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ action: 'menu.delete', outcome: 'denied' }));
  });

  it('le restaurant d’un autre : « introuvable » pour chaque action, rien n’est lu ni écrit', async () => {
    assertRestaurantOwnership.mockRejectedValue(new NotFoundError('introuvable'));
    const actions = [
      () => createMenuAction(menu),
      () => updateMenuAction({ ...menu, menuId: MENU }),
      () => setMenuActiveAction({ restaurantId: RESTAURANT, menuId: MENU, isActive: false }),
      () => reorderMenusAction({ restaurantId: RESTAURANT, categoryId: CATEGORY, menuIds: [MENU] }),
      () => deleteMenuAction({ restaurantId: RESTAURANT, menuId: MENU }),
      () => prepareMenuPhotoUploadAction({ restaurantId: RESTAURANT, menuId: MENU, format: 'webp' }),
      () => removeMenuPhotoAction({ restaurantId: RESTAURANT, menuId: MENU }),
    ];
    for (const action of actions) expect(await action()).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.calls).toHaveLength(0);
  });
});

describe('photo d’un menu : préparation, enregistrement, retrait', () => {
  it('prépare deux chemins du dossier du restaurant et un emplacement signé lié au restaurant ET au menu', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: { id: MENU } }];

    const result = await prepareMenuPhotoUploadAction({ restaurantId: RESTAURANT, menuId: MENU, format: 'webp' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.main.path).toMatch(new RegExp(`^${RESTAURANT}/[0-9a-f-]{36}\\.webp$`));
    expect(result.data.thumbnail.path).not.toBe(result.data.main.path);
    expect(decodeMenuSlot(result.data.slot, HMAC_KEY, Date.now())).toEqual({
      restaurantId: RESTAURANT,
      menuId: MENU,
      mainPath: result.data.main.path,
      thumbnailPath: result.data.thumbnail.path,
    });
  });

  it('un menu inconnu : « introuvable », aucune autorisation d’envoi', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: null }];

    expect(await prepareMenuPhotoUploadAction({ restaurantId: RESTAURANT, menuId: MENU, format: 'webp' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(env.storage.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('le stockage refuse (restaurant archivé) : « interdit »', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: { id: MENU } }];
    env.storage.createSignedUploadUrl.mockResolvedValue({ data: null, error: { message: 'row-level security' } });

    expect(await prepareMenuPhotoUploadAction({ restaurantId: RESTAURANT, menuId: MENU, format: 'webp' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('limitation de débit des envois : 20 par heure, la vingt-et-unième est refusée', async () => {
    expect(RATE_LIMIT_RULES.upload.limit).toBe(20);
    env.outcomes['restaurant_menus.select'] = [{ data: { id: MENU } }];
    const results = [];
    for (let i = 0; i < 21; i++) results.push(await prepareMenuPhotoUploadAction({ restaurantId: RESTAURANT, menuId: MENU, format: 'webp' }));

    expect(results.slice(0, 20).every((result) => result.ok)).toBe(true);
    expect(results[20]).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
  });

  it('enregistrement : un emplacement falsifié, d’un autre menu ou d’un autre restaurant est refusé sans lire aucun fichier', async () => {
    env.outcomes['restaurant_menus.select'] = [{ data: { id: MENU } }];
    const prepared = await prepareMenuPhotoUploadAction({ restaurantId: RESTAURANT, menuId: MENU, format: 'webp' });
    if (!prepared.ok) throw new Error('préparation impossible');
    env.storage.list.mockClear();
    env.storage.download.mockClear();

    for (const input of [
      { restaurantId: RESTAURANT, menuId: MENU, slot: 'pas-un-emplacement.signature' },
      { restaurantId: RESTAURANT, menuId: '55555555-5555-4555-8555-555555555599', slot: prepared.data.slot },
      { restaurantId: '33333333-3333-4333-8333-333333333399', menuId: MENU, slot: prepared.data.slot },
    ]) {
      expect(await registerMenuPhotoAction(input)).toMatchObject({ ok: false, error: { code: 'VALIDATION', fieldErrors: { slot: ['invalid_slot'] } } });
    }
    expect(env.storage.list).not.toHaveBeenCalled();
    expect(env.storage.download).not.toHaveBeenCalled();
  });

  it('le navigateur n’envoie ni chemin ni nom de fichier : tout champ supplémentaire est refusé', async () => {
    for (const extra of [{ path: 'x' }, { photoPath: 'x' }, { thumbnailPath: 'x' }]) {
      expect(await registerMenuPhotoAction({ restaurantId: RESTAURANT, menuId: MENU, slot: 'a.b', ...extra })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
  });
});

describe('enregistrement d’une photo CARRÉE (vrai contrôle des octets)', () => {
  let square: Uint8Array;
  let thumbSquare: Uint8Array;
  let landscape: Uint8Array;

  beforeAll(async () => {
    const make = async (width: number, height: number) =>
      new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 60 } } }).webp({ quality: 50 }).toBuffer());
    square = await make(1200, 1200);
    thumbSquare = await make(400, 400);
    landscape = await make(1200, 800);
  });

  const MAIN = `${RESTAURANT}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.webp`;
  const THUMB = `${RESTAURANT}/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.webp`;
  const OLD_MAIN = `${RESTAURANT}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp`;
  const OLD_THUMB = `${RESTAURANT}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp`;

  async function run(files: Record<string, Uint8Array>, current = { photo_path: null as string | null, thumbnail_path: null as string | null }) {
    const { registerMenuPhoto } = await import('../services/menu-photo');
    const local = createRecordingClient();
    const removed: string[] = [];
    local.storage.list.mockImplementation(async (folder: string, options: { search: string }) => {
      const bytes = files[`${folder}/${options.search}`];
      return { data: bytes ? [{ id: `objet-${folder}/${options.search}`, name: options.search, metadata: { size: bytes.length } }] : [], error: null };
    });
    local.storage.download.mockImplementation(async (path: string) => {
      const bytes = files[path];
      return bytes ? { data: new Blob([bytes as BlobPart]), error: null } : { data: null, error: { message: 'absent' } };
    });
    local.storage.remove.mockImplementation(async (paths: string[]) => {
      removed.push(...paths);
      return { data: [], error: null };
    });
    local.outcomes['restaurant_menus.select'] = [{ data: current }];
    const result = await registerMenuPhoto(local.client as unknown as DbClient, { actorId: USER_ID, restaurantId: RESTAURANT, menuId: MENU, mainPath: MAIN, thumbnailPath: THUMB }, registry);
    return { result, removed, local };
  }

  it('une photo carrée et sa miniature carrée sont posées sur le menu', async () => {
    const { result, local, removed } = await run({ [MAIN]: square, [THUMB]: thumbSquare });

    expect(result).toEqual({ ok: true });
    // Le propriétaire n'écrit plus le chemin lui-même : le serveur le pose, avec les identifiants d'objet relus.
    expect(local.callsTo('restaurant_menus', 'update')).toHaveLength(0);
    expect(registry.setMenuPhoto).toHaveBeenCalledWith({
      actorId: USER_ID,
      restaurantId: RESTAURANT,
      menuId: MENU,
      photo: {
        main: { path: MAIN, objectId: `objet-${MAIN}` },
        thumbnail: { path: THUMB, objectId: `objet-${THUMB}` },
      },
    });
    expect(removed).toEqual([]);
  });

  it('remplacer la photo supprime les anciens fichiers après coup', async () => {
    const { result, removed } = await run({ [MAIN]: square, [THUMB]: thumbSquare }, { photo_path: OLD_MAIN, thumbnail_path: OLD_THUMB });

    expect(result).toEqual({ ok: true });
    expect(removed).toEqual([OLD_MAIN, OLD_THUMB]);
  });

  it('une image NON carrée (ratio 3:2) est refusée et les deux fichiers sont supprimés', async () => {
    const { result, removed } = await run({ [MAIN]: landscape, [THUMB]: thumbSquare });

    expect(result).toEqual({ ok: false, code: 'invalid_dimensions' });
    expect(removed.sort()).toEqual([MAIN, THUMB].sort());
    expect(registry.setMenuPhoto).not.toHaveBeenCalled();
  });

  it('un exécutable renommé en .webp est refusé et supprimé', async () => {
    const exe = new Uint8Array(4096);
    exe.set([0x4d, 0x5a, 0x90, 0x00]);

    const { result, removed } = await run({ [MAIN]: exe, [THUMB]: thumbSquare });

    expect(result).toEqual({ ok: false, code: 'unsupported_type' });
    expect(removed).toHaveLength(2);
  });

  it('une miniature plus large que 400 px est refusée', async () => {
    const { result } = await run({ [MAIN]: square, [THUMB]: square });

    expect(result).toEqual({ ok: false, code: 'invalid_dimensions' });
  });

  it('un fichier remplacé entre la relecture et l’enregistrement est refusé, les nouveaux fichiers sont supprimés', async () => {
    registry.setMenuPhoto.mockResolvedValue({ ok: false, code: 'missing_file' });

    const { result, removed } = await run({ [MAIN]: square, [THUMB]: thumbSquare }, { photo_path: OLD_MAIN, thumbnail_path: OLD_THUMB });

    expect(result).toEqual({ ok: false, code: 'missing_file' });
    // Seuls les NOUVEAUX fichiers sont supprimés : l'ancienne photo reste en place.
    expect(removed.sort()).toEqual([MAIN, THUMB].sort());
  });

  it('un restaurant suspendu ou archivé entre-temps : « interdit » (jamais le détail), les nouveaux fichiers sont supprimés', async () => {
    registry.setMenuPhoto.mockResolvedValue({ ok: false, code: 'forbidden' });
    const { registerMenuPhoto } = await import('../services/menu-photo');
    const local = createRecordingClient();
    const removed: string[] = [];
    local.storage.list.mockImplementation(async (folder: string, options: { search: string }) => ({
      data: [{ id: `objet-${folder}/${options.search}`, name: options.search, metadata: { size: 1000 } }],
      error: null,
    }));
    local.storage.download.mockImplementation(async (path: string) => ({ data: new Blob([(path === MAIN ? square : thumbSquare) as BlobPart]), error: null }));
    local.storage.remove.mockImplementation(async (paths: string[]) => {
      removed.push(...paths);
      return { data: [], error: null };
    });
    local.outcomes['restaurant_menus.select'] = [{ data: { photo_path: null, thumbnail_path: null } }];

    await expect(
      registerMenuPhoto(local.client as unknown as DbClient, { actorId: USER_ID, restaurantId: RESTAURANT, menuId: MENU, mainPath: MAIN, thumbnailPath: THUMB }, registry),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(removed.sort()).toEqual([MAIN, THUMB].sort());
  });
});

describe('retrait de la photo d’un menu : écrit par le serveur', () => {
  const OLD_MAIN = `${RESTAURANT}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.webp`;
  const OLD_THUMB = `${RESTAURANT}/dddddddd-dddd-4ddd-8ddd-dddddddddddd.webp`;

  it('efface les deux chemins par le serveur, puis supprime les anciens fichiers du stockage', async () => {
    const { removeMenuPhoto } = await import('../services/menu-photo');
    const local = createRecordingClient();
    local.outcomes['restaurant_menus.select'] = [{ data: { photo_path: OLD_MAIN, thumbnail_path: OLD_THUMB } }];

    await removeMenuPhoto(local.client as unknown as DbClient, RESTAURANT, MENU, USER_ID, registry);

    expect(registry.setMenuPhoto).toHaveBeenCalledWith({ actorId: USER_ID, restaurantId: RESTAURANT, menuId: MENU, photo: null });
    expect(local.callsTo('restaurant_menus', 'update')).toHaveLength(0);
    expect(local.storage.remove).toHaveBeenCalledWith([OLD_MAIN, OLD_THUMB]);
  });

  it('refusé par la base : « interdit », et les fichiers du stockage ne sont PAS supprimés', async () => {
    const { removeMenuPhoto } = await import('../services/menu-photo');
    registry.setMenuPhoto.mockResolvedValue({ ok: false, code: 'forbidden' });
    const local = createRecordingClient();
    local.outcomes['restaurant_menus.select'] = [{ data: { photo_path: OLD_MAIN, thumbnail_path: OLD_THUMB } }];

    await expect(removeMenuPhoto(local.client as unknown as DbClient, RESTAURANT, MENU, USER_ID, registry)).rejects.toBeInstanceOf(ForbiddenError);
    expect(local.storage.remove).not.toHaveBeenCalled();
  });
});
