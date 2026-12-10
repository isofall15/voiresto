import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { localSupabase, type LocalSupabase } from './helpers';

// « server-only » protège le code serveur d'une importation par le navigateur ; un test Node peut l'importer.
vi.mock('server-only', () => ({}));
// L'enregistrement des photos passe par le registre du serveur (F7) : le VRAI code, avec la clé de service locale du test.
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => admin }));

const { insertRestaurant } = await import('../../src/features/restaurants/services/insert-restaurant');
const { buildMenuPhotoPath, registerMenuPhoto, removeMenuPhoto } = await import('../../src/features/menus/services/menu-photo');
const { serverPhotoRegistry } = await import('../../src/features/restaurant-photos/services/photo-registry');

// Gestion des menus (prompt 15) avec les VRAIS services locaux (base, authentification, stockage) :
//  - quinze menus au plus par catégorie, y compris sous des envois SIMULTANÉS du propriétaire par l'API ;
//  - un restaurateur A ne lit, ne modifie, ne supprime rien dans les menus et les catégories d'un restaurateur B ;
//  - la photo d'un menu est une image carrée : un exécutable renommé, une image non carrée ou trop lourde sont rejetés ET supprimés
//    du stockage ; un menu ne reçoit jamais le fichier d'un autre restaurant.
// Les comptes et données d'essai sont créés avec la clé secrète locale et supprimés à la fin.

const BUCKET = 'menu-photos';
const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const PASSWORD = `Essai-${randomUUID()}`;

let local: LocalSupabase;
let admin: SupabaseClient;
let anon: SupabaseClient;
let countryId: string;

type Account = { id: string; client: SupabaseClient };
let a: Account;
let b: Account;
let restaurantA: string;
let restaurantB: string;
const createdUsers: string[] = [];
const createdRestaurants: string[] = [];

async function account(label: string): Promise<Account> {
  const email = `menus-${label}-${randomUUID()}@exemple.test`;
  const created = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: `Essai ${label}` } });
  const id = created.data.user?.id;
  expect(id, `création du compte ${label}`).toBeDefined();
  createdUsers.push(id!);
  const client = createClient(local.url, local.anonKey, noSession);
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  expect(signedIn.error, `connexion du compte ${label}`).toBeNull();
  return { id: id!, client };
}

const columns = (suffix: string) => ({
  name: `Menus ${suffix}`,
  description: null,
  country_id: countryId,
  region_id: null,
  department_id: null,
  arrondissement_id: null,
  commune_id: null,
  locality_id: null,
  neighborhood: 'Médina',
  manual_locality: null,
  phone_country_code: '221',
  phone_number: '771234567',
  latitude: 14.6937,
  longitude: -17.4441,
});

async function categoryOf(restaurantId: string, kind: string): Promise<string> {
  const { data, error } = await admin.from('menu_categories').select('id').eq('restaurant_id', restaurantId).eq('kind', kind).single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function image(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 20, g: 120, b: 60 } } }).webp({ quality: 50 }).toBuffer();
}

async function upload(owner: Account, path: string, body: Buffer | Uint8Array, contentType: string) {
  const signed = await owner.client.storage.from(BUCKET).createSignedUploadUrl(path);
  expect(signed.error, `adresse d'envoi pour ${path}`).toBeNull();
  const sent = await anon.storage.from(BUCKET).uploadToSignedUrl(path, signed.data!.token, body, { contentType });
  expect(sent.error, `envoi de ${path}`).toBeNull();
}

async function storedPaths(restaurantId: string): Promise<string[]> {
  const { data, error } = await admin.storage.from(BUCKET).list(restaurantId, { limit: 100 });
  expect(error).toBeNull();
  return (data ?? []).map((item) => `${restaurantId}/${item.name}`);
}

async function newMenu(owner: Account, restaurantId: string, categoryId: string, name: string): Promise<string> {
  const { data, error } = await owner.client
    .from('restaurant_menus')
    .insert({ restaurant_id: restaurantId, category_id: categoryId, name })
    .select('id')
    .single();
  expect(error, `création du menu ${name}`).toBeNull();
  return data!.id as string;
}

beforeAll(async () => {
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
  anon = createClient(local.url, local.anonKey, noSession);

  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'lecture du Sénégal (données de départ chargées ?)').toBeNull();
  countryId = country.data!.id as string;

  a = await account('a');
  b = await account('b');
  restaurantA = await insertRestaurant(a.client as never, a.id, columns('A') as never, 'Africa/Dakar');
  restaurantB = await insertRestaurant(b.client as never, b.id, columns('B') as never, 'Africa/Dakar');
  createdRestaurants.push(restaurantA, restaurantB);
}, 60_000);

afterAll(async () => {
  for (const id of createdRestaurants) {
    const paths = await storedPaths(id);
    if (paths.length > 0) await admin.storage.from(BUCKET).remove(paths);
    await admin.from('restaurant_menus').delete().eq('restaurant_id', id);
    await admin.from('subscriptions').delete().eq('restaurant_id', id);
    await admin.from('restaurants').delete().eq('id', id);
  }
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe('quinze menus au plus par catégorie, sous des envois simultanés du propriétaire', () => {
  it('vingt insertions simultanées par l’API : exactement quinze acceptées, les cinq autres refusées par la base', async () => {
    const created = await insertRestaurant(a.client as never, a.id, columns('Limite') as never, 'Africa/Dakar');
    createdRestaurants.push(created);
    const category = await categoryOf(created, 'lunch');

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        a.client.from('restaurant_menus').insert({ restaurant_id: created, category_id: category, name: `Menu ${index + 1}`, position: index }),
      ),
    );

    const accepted = results.filter((result) => result.error === null).length;
    const refused = results.filter((result) => result.error?.code === '23514').length;
    expect({ accepted, refused }).toEqual({ accepted: 15, refused: 5 });
    const count = await admin.from('restaurant_menus').select('id', { count: 'exact', head: true }).eq('category_id', category);
    expect(count.count).toBe(15);

    // Le seizième est refusé aussi hors concurrence ; une autre catégorie du même restaurant n'est pas touchée.
    const sixteenth = await a.client.from('restaurant_menus').insert({ restaurant_id: created, category_id: category, name: 'Seizième' });
    expect(sixteenth.error?.code).toBe('23514');
    const other = await a.client.from('restaurant_menus').insert({ restaurant_id: created, category_id: await categoryOf(created, 'dinner'), name: 'Dîner' });
    expect(other.error).toBeNull();
  }, 90_000);
});

describe('un restaurateur A face aux menus d’un restaurateur B (appels directs de l’API)', () => {
  let menuB: string;
  let categoryB: string;

  beforeAll(async () => {
    categoryB = await categoryOf(restaurantB, 'lunch');
    menuB = await newMenu(b, restaurantB, categoryB, 'Menu de B');
  });

  it('ne lit ni ses menus ni ses catégories', async () => {
    const menus = await a.client.from('restaurant_menus').select('*').eq('restaurant_id', restaurantB);
    const categories = await a.client.from('menu_categories').select('*').eq('restaurant_id', restaurantB);

    expect(menus.error).toBeNull();
    expect(menus.data).toEqual([]);
    expect(categories.data).toEqual([]);
  });

  it('ne modifie ni ne supprime un menu de B, ni ses horaires, ni son état', async () => {
    const renamed = await a.client.from('restaurant_menus').update({ name: 'Piraté' }).eq('id', menuB).select('id');
    const removed = await a.client.from('restaurant_menus').delete().eq('id', menuB).select('id');
    const hours = await a.client.from('menu_categories').update({ start_time: '01:00', end_time: '02:00' }).eq('id', categoryB).select('id');

    expect(renamed.data).toEqual([]);
    expect(removed.data).toEqual([]);
    expect(hours.data).toEqual([]);
    const row = await admin.from('restaurant_menus').select('name').eq('id', menuB).single();
    expect(row.data?.name).toBe('Menu de B');
    const category = await admin.from('menu_categories').select('start_time, is_active').eq('id', categoryB).single();
    expect(category.data).toEqual({ start_time: null, is_active: false });
  });

  it('n’ajoute pas de menu chez B, ni chez soi dans la catégorie de B', async () => {
    const inB = await a.client.from('restaurant_menus').insert({ restaurant_id: restaurantB, category_id: categoryB, name: 'Intrus' });
    expect(inB.error?.code).toBe('42501');
    const crossed = await a.client.from('restaurant_menus').insert({ restaurant_id: restaurantA, category_id: categoryB, name: 'Croisé' });
    expect(crossed.error?.code).toBe('23503');
    const count = await admin.from('restaurant_menus').select('id', { count: 'exact', head: true }).eq('category_id', categoryB);
    expect(count.count).toBe(1);
  });

  it('ne déplace pas son menu dans la catégorie de B', async () => {
    const own = await newMenu(a, restaurantA, await categoryOf(restaurantA, 'snack'), 'Mon menu');

    const moved = await a.client.from('restaurant_menus').update({ category_id: categoryB }).eq('id', own);
    const moved2 = await a.client.from('restaurant_menus').update({ restaurant_id: restaurantB }).eq('id', own);

    expect(moved.error?.code).toBe('23503');
    expect(moved2.error?.code).toBe('42501');
  });

  it('ne lit ni ne supprime les fichiers de B, et n’obtient aucune autorisation d’envoi dans son dossier', async () => {
    const path = buildMenuPhotoPath(restaurantB, 'webp');
    await admin.storage.from(BUCKET).upload(path, await image(100, 100), { contentType: 'image/webp' });

    const read = await a.client.storage.from(BUCKET).download(path);
    const removed = await a.client.storage.from(BUCKET).remove([path]);
    const signed = await a.client.storage.from(BUCKET).createSignedUploadUrl(buildMenuPhotoPath(restaurantB, 'webp'));

    expect(read.error).not.toBeNull();
    expect(removed.data ?? []).toEqual([]);
    expect(signed.error).not.toBeNull();
    expect(await storedPaths(restaurantB)).toContain(path);
  });

  it('ne pose pas la photo de B sur son propre menu (le fichier d’un autre dossier est refusé)', async () => {
    const own = await newMenu(a, restaurantA, await categoryOf(restaurantA, 'breakfast'), 'Menu photo croisée');
    const foreign = await a.client.from('restaurant_menus').update({
      photo_path: buildMenuPhotoPath(restaurantB, 'webp'),
      thumbnail_path: buildMenuPhotoPath(restaurantB, 'webp'),
    }).eq('id', own);

    // F7 : le propriétaire n'écrit plus de chemin de photo (droit de colonne retiré) ; avant, la règle de chemin le refusait (23514).
    expect(foreign.error?.code).toBe('42501');
  });
});

describe('F7 : le propriétaire ne pose pas lui-même une photo sur son menu', () => {
  it('des fichiers déposés directement dans son dossier ne deviennent pas la photo d’un menu : ni écriture, ni retrait, ni fonction', async () => {
    const menuId = await newMenu(a, restaurantA, await categoryOf(restaurantA, 'lunch'), 'Menu sans écriture directe');
    const paths = { main: buildMenuPhotoPath(restaurantA, 'webp'), thumbnail: buildMenuPhotoPath(restaurantA, 'webp') };
    await upload(a, paths.main, await image(800, 800), 'image/webp');
    await upload(a, paths.thumbnail, await image(400, 400), 'image/webp');

    const set = await a.client.from('restaurant_menus').update({ photo_path: paths.main, thumbnail_path: paths.thumbnail }).eq('id', menuId);
    expect(set.error?.code).toBe('42501');
    const asOwner = await a.client.rpc('set_menu_photo', {
      p_actor: a.id,
      p_restaurant_id: restaurantA,
      p_menu_id: menuId,
      p_photo_path: paths.main,
      p_photo_object_id: randomUUID(),
      p_thumbnail_path: paths.thumbnail,
      p_thumbnail_object_id: randomUUID(),
    });
    expect(asOwner.error?.code).toBe('42501');

    const row = await admin.from('restaurant_menus').select('photo_path, thumbnail_path').eq('id', menuId).single();
    expect(row.data).toEqual({ photo_path: null, thumbnail_path: null });
  });

  it('la base refuse un fichier remplacé après la relecture (autre identifiant d’objet)', async () => {
    const menuId = await newMenu(a, restaurantA, await categoryOf(restaurantA, 'lunch'), 'Menu remplacé');
    const paths = { main: buildMenuPhotoPath(restaurantA, 'webp'), thumbnail: buildMenuPhotoPath(restaurantA, 'webp') };
    await upload(a, paths.main, await image(800, 800), 'image/webp');
    await upload(a, paths.thumbnail, await image(400, 400), 'image/webp');

    const refused = await admin.rpc('set_menu_photo', {
      p_actor: a.id,
      p_restaurant_id: restaurantA,
      p_menu_id: menuId,
      p_photo_path: paths.main,
      p_photo_object_id: randomUUID(),
      p_thumbnail_path: paths.thumbnail,
      p_thumbnail_object_id: randomUUID(),
    });

    expect(refused.error?.code).toBe('P0002');
    const row = await admin.from('restaurant_menus').select('photo_path').eq('id', menuId).single();
    expect(row.data?.photo_path).toBeNull();
  });
});

describe('photo d’un menu : le serveur relit les fichiers du VRAI stockage (image carrée)', () => {
  async function menuWithoutPhoto(name: string) {
    const id = await newMenu(a, restaurantA, await categoryOf(restaurantA, 'dinner'), name);
    return id;
  }

  async function pair(format: 'webp' | 'jpg' = 'webp') {
    return { main: buildMenuPhotoPath(restaurantA, format), thumbnail: buildMenuPhotoPath(restaurantA, format) };
  }

  it('une photo carrée et sa miniature carrée sont posées sur le menu ; la remplacer supprime les anciens fichiers', async () => {
    const menuId = await menuWithoutPhoto('Menu carré');
    const first = await pair();
    await upload(a, first.main, await image(1200, 1200), 'image/webp');
    await upload(a, first.thumbnail, await image(400, 400), 'image/webp');

    const registered = await registerMenuPhoto(a.client as never, { actorId: a.id, restaurantId: restaurantA, menuId, mainPath: first.main, thumbnailPath: first.thumbnail }, serverPhotoRegistry);

    expect(registered).toEqual({ ok: true });
    const row = await admin.from('restaurant_menus').select('photo_path, thumbnail_path').eq('id', menuId).single();
    expect(row.data).toEqual({ photo_path: first.main, thumbnail_path: first.thumbnail });

    const second = await pair();
    await upload(a, second.main, await image(800, 800), 'image/webp');
    await upload(a, second.thumbnail, await image(400, 400), 'image/webp');
    expect(await registerMenuPhoto(a.client as never, { actorId: a.id, restaurantId: restaurantA, menuId, mainPath: second.main, thumbnailPath: second.thumbnail }, serverPhotoRegistry)).toEqual({ ok: true });
    const stored = await storedPaths(restaurantA);
    expect(stored).not.toContain(first.main);
    expect(stored).not.toContain(first.thumbnail);
    expect(stored).toContain(second.main);

    await removeMenuPhoto(a.client as never, restaurantA, menuId, a.id, serverPhotoRegistry);
    const cleared = await admin.from('restaurant_menus').select('photo_path, thumbnail_path').eq('id', menuId).single();
    expect(cleared.data).toEqual({ photo_path: null, thumbnail_path: null });
    expect(await storedPaths(restaurantA)).not.toContain(second.main);
  });

  it('une image NON carrée est REJETÉE et supprimée du stockage ; le menu n’est pas modifié', async () => {
    const menuId = await menuWithoutPhoto('Menu paysage');
    const paths = await pair();
    await upload(a, paths.main, await image(1200, 800), 'image/webp');
    await upload(a, paths.thumbnail, await image(400, 400), 'image/webp');

    const result = await registerMenuPhoto(a.client as never, { actorId: a.id, restaurantId: restaurantA, menuId, mainPath: paths.main, thumbnailPath: paths.thumbnail }, serverPhotoRegistry);

    expect(result).toEqual({ ok: false, code: 'invalid_dimensions' });
    const stored = await storedPaths(restaurantA);
    expect(stored).not.toContain(paths.main);
    expect(stored).not.toContain(paths.thumbnail);
    const row = await admin.from('restaurant_menus').select('photo_path').eq('id', menuId).single();
    expect(row.data?.photo_path).toBeNull();
  });

  it('un exécutable renommé en .jpg est REJETÉ et supprimé du stockage', async () => {
    const menuId = await menuWithoutPhoto('Menu piégé');
    const paths = await pair('jpg');
    const exe = new Uint8Array(4096);
    exe.set([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    await upload(a, paths.main, exe, 'image/jpeg');
    await upload(a, paths.thumbnail, exe, 'image/jpeg');

    const result = await registerMenuPhoto(a.client as never, { actorId: a.id, restaurantId: restaurantA, menuId, mainPath: paths.main, thumbnailPath: paths.thumbnail }, serverPhotoRegistry);

    expect(result).toEqual({ ok: false, code: 'unsupported_type' });
    const stored = await storedPaths(restaurantA);
    expect(stored).not.toContain(paths.main);
    expect(stored).not.toContain(paths.thumbnail);
  });

  it('un fichier trop lourd est REJETÉ et supprimé du stockage', async () => {
    const menuId = await menuWithoutPhoto('Menu lourd');
    const paths = await pair();
    await upload(a, paths.main, Buffer.concat([await image(1200, 1200), Buffer.alloc(1.5 * 1024 * 1024)]), 'image/webp');
    await upload(a, paths.thumbnail, await image(400, 400), 'image/webp');

    const result = await registerMenuPhoto(a.client as never, { actorId: a.id, restaurantId: restaurantA, menuId, mainPath: paths.main, thumbnailPath: paths.thumbnail }, serverPhotoRegistry);

    expect(result).toEqual({ ok: false, code: 'too_large' });
    expect(await storedPaths(restaurantA)).not.toContain(paths.main);
  });

  it('un fichier jamais envoyé : « missing_file »', async () => {
    const menuId = await menuWithoutPhoto('Menu sans fichier');
    const paths = await pair();

    expect(await registerMenuPhoto(a.client as never, { actorId: a.id, restaurantId: restaurantA, menuId, mainPath: paths.main, thumbnailPath: paths.thumbnail }, serverPhotoRegistry)).toEqual({
      ok: false,
      code: 'missing_file',
    });
  });

  it('le menu de B : A ne peut ni lire le menu ni lui poser une photo', async () => {
    const menuB = await newMenu(b, restaurantB, await categoryOf(restaurantB, 'dinner'), 'Menu protégé');
    const paths = await pair();
    await upload(a, paths.main, await image(800, 800), 'image/webp');
    await upload(a, paths.thumbnail, await image(400, 400), 'image/webp');

    await expect(
      registerMenuPhoto(a.client as never, { actorId: a.id, restaurantId: restaurantB, menuId: menuB, mainPath: paths.main, thumbnailPath: paths.thumbnail }, serverPhotoRegistry),
    ).rejects.toThrow();
    const row = await admin.from('restaurant_menus').select('photo_path').eq('id', menuB).single();
    expect(row.data?.photo_path).toBeNull();
  });
});
