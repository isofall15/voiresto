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
const { registerPhoto } = await import('../../src/features/restaurant-photos/services/register-photo');
const { serverPhotoRegistry } = await import('../../src/features/restaurant-photos/services/photo-registry');
const { buildPhotoPath } = await import('../../src/features/restaurant-photos/services/photo-slot');

// Gestion des restaurants (prompt 14) avec les VRAIS services locaux (base, authentification, stockage) :
//  - un restaurateur A ne lit, ne modifie, ne supprime et ne téléverse rien dans le restaurant d'un restaurateur B (appels directs
//    de l'API, avec la session de A) ;
//  - un fichier de type falsifié (exécutable renommé en .jpg) et un fichier trop lourd sont rejetés ET supprimés du stockage ;
//  - le statut et la visibilité envoyés par le client sont refusés ; la limite de huit photos tient sous des envois simultanés.
// Les comptes et données d'essai sont créés avec la clé secrète locale et supprimés à la fin.

const BUCKET = 'restaurant-photos';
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
  const email = `gestion-${label}-${randomUUID()}@exemple.test`;
  const created = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: `Essai ${label}` },
  });
  const id = created.data.user?.id;
  expect(id, `création du compte ${label}`).toBeDefined();
  createdUsers.push(id!);

  const client = createClient(local.url, local.anonKey, noSession);
  const signedIn = await client.auth.signInWithPassword({ email, password: PASSWORD });
  expect(signedIn.error, `connexion du compte ${label}`).toBeNull();
  return { id: id!, client };
}

const columns = (suffix: string) => ({
  name: `Gestion ${suffix}`,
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

async function webp(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 20, g: 120, b: 60 } } })
    .webp({ quality: 50 })
    .toBuffer();
}

/** Envoie un fichier au stockage comme le fait le navigateur : adresse d'envoi préparée avec la session de l'utilisateur. */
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

beforeAll(async () => {
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
  anon = createClient(local.url, local.anonKey, noSession);

  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'lecture du Sénégal (données de départ chargées ?)').toBeNull();
  countryId = country.data!.id as string;

  a = await account('a');
  b = await account('b');

  // A crée son restaurant COMME LE FAIT LE SERVEUR (service d'insertion, client de l'utilisateur, RLS) ; B a le sien.
  restaurantA = await insertRestaurant(a.client as never, a.id, columns('A') as never, 'Africa/Dakar');
  restaurantB = await insertRestaurant(b.client as never, b.id, columns('B') as never, 'Africa/Dakar');
  createdRestaurants.push(restaurantA, restaurantB);
}, 60_000);

afterAll(async () => {
  for (const id of createdRestaurants) {
    const paths = await storedPaths(id);
    if (paths.length > 0) await admin.storage.from(BUCKET).remove(paths);
    await admin.from('subscriptions').delete().eq('restaurant_id', id);
    await admin.from('restaurants').delete().eq('id', id);
  }
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe('création d’un restaurant par le propriétaire (service d’insertion, RLS)', () => {
  it('crée un BROUILLON non visible, au nom de la session, avec un abonnement « en attente » et un identifiant d’URL du serveur', async () => {
    const { data, error } = await admin
      .from('restaurants')
      .select('owner_id, status, is_publicly_visible, slug, timezone, subscriptions(status)')
      .eq('id', restaurantA)
      .single();

    expect(error).toBeNull();
    expect(data).toMatchObject({ owner_id: a.id, status: 'draft', is_publicly_visible: false, timezone: 'Africa/Dakar' });
    expect(data?.slug).toMatch(/^gestion-a-[a-z0-9]{6}$/);
    const subscription = Array.isArray(data?.subscriptions) ? data?.subscriptions[0] : data?.subscriptions;
    expect(subscription?.status).toBe('pending');
  });

  it('le client ne fixe ni le statut, ni la visibilité, ni le propriétaire à la création', async () => {
    const slug = `essai-${randomUUID().slice(0, 8)}`;
    const base = { ...columns('X'), slug, timezone: 'Africa/Dakar' };

    for (const extra of [{ status: 'active' }, { is_publicly_visible: true }, { owner_id: b.id }]) {
      const result = await a.client.from('restaurants').insert({ owner_id: a.id, ...base, ...extra });
      expect(result.error?.code, JSON.stringify(extra)).toBe('42501');
    }
    const none = await admin.from('restaurants').select('id').eq('slug', slug);
    expect(none.data).toEqual([]);
  });

  it('le statut et la visibilité d’un restaurant existant ne se modifient pas par l’API (le champ envoyé par le client est refusé)', async () => {
    for (const patch of [{ status: 'active' }, { status: 'pending_payment' }, { status: 'archived' }, { is_publicly_visible: true }, { owner_id: b.id }]) {
      const result = await a.client.from('restaurants').update(patch).eq('id', restaurantA);
      expect(result.error?.code, JSON.stringify(patch)).toBe('42501');
    }
    const row = await admin.from('restaurants').select('status, is_publicly_visible, owner_id').eq('id', restaurantA).single();
    expect(row.data).toEqual({ status: 'draft', is_publicly_visible: false, owner_id: a.id });
  });

  it('le propriétaire modifie les champs de sa fiche', async () => {
    const result = await a.client.from('restaurants').update({ name: 'Gestion A (modifié)' }).eq('id', restaurantA).select('name');

    expect(result.error).toBeNull();
    expect(result.data).toEqual([{ name: 'Gestion A (modifié)' }]);
  });
});

describe('un restaurateur A face au restaurant d’un restaurateur B (appels directs de l’API)', () => {
  it('ne le lit pas, ni sa fiche, ni son abonnement, ni ses photos', async () => {
    for (const table of ['restaurants', 'subscriptions'] as const) {
      const column = table === 'restaurants' ? 'id' : 'restaurant_id';
      const result = await a.client.from(table).select('*').eq(column, restaurantB);
      expect(result.error).toBeNull();
      expect(result.data, table).toEqual([]);
    }
    const photos = await a.client.from('restaurant_photos').select('*').eq('restaurant_id', restaurantB);
    expect(photos.data).toEqual([]);
  });

  it('ne le modifie pas', async () => {
    const result = await a.client.from('restaurants').update({ name: 'Piraté' }).eq('id', restaurantB).select('id');

    expect(result.data).toEqual([]);
    const row = await admin.from('restaurants').select('name').eq('id', restaurantB).single();
    expect(row.data?.name).toBe('Gestion B');
  });

  it('ne le supprime pas (aucun droit de suppression)', async () => {
    const result = await a.client.from('restaurants').delete().eq('id', restaurantB);

    expect(result.error?.code).toBe('42501');
    const row = await admin.from('restaurants').select('id').eq('id', restaurantB);
    expect(row.data).toHaveLength(1);
  });

  it('n’y ajoute pas de photo et n’obtient aucune autorisation d’envoi dans son dossier', async () => {
    const path = buildPhotoPath(restaurantB, 'webp');

    const row = await a.client.from('restaurant_photos').insert({
      restaurant_id: restaurantB,
      storage_path: path,
      position: 0,
      alt_text: 'Photo',
      content_type: 'image/webp',
      width: 800,
      height: 600,
      byte_size: 1000,
    });
    expect(row.error?.code).toBe('42501');

    const signed = await a.client.storage.from(BUCKET).createSignedUploadUrl(path);
    expect(signed.error).not.toBeNull();
    expect(signed.data).toBeNull();
  });

  it('ne téléverse pas directement dans son dossier, ni sans jeton, ni avec la clé publique seule', async () => {
    const path = buildPhotoPath(restaurantB, 'webp');
    const body = await webp(100, 100);

    const asA = await a.client.storage.from(BUCKET).upload(path, body, { contentType: 'image/webp' });
    expect(asA.error).not.toBeNull();
    const asVisitor = await anon.storage.from(BUCKET).upload(path, body, { contentType: 'image/webp' });
    expect(asVisitor.error).not.toBeNull();
    expect(await storedPaths(restaurantB)).toEqual([]);
  });

  it('ne lit ni ne supprime les fichiers de B', async () => {
    const path = buildPhotoPath(restaurantB, 'webp');
    await admin.storage.from(BUCKET).upload(path, await webp(100, 100), { contentType: 'image/webp' });

    const read = await a.client.storage.from(BUCKET).download(path);
    expect(read.error).not.toBeNull();
    const removed = await a.client.storage.from(BUCKET).remove([path]);
    expect(removed.data ?? []).toEqual([]);
    expect(await storedPaths(restaurantB)).toContain(path);
  });

  it('ne lit pas le brouillon de B et n’écrit pas à son nom', async () => {
    await b.client.from('restaurant_drafts').insert({ owner_id: b.id, step: 2, data: { name: 'Secret de B' } });

    const read = await a.client.from('restaurant_drafts').select('*').eq('owner_id', b.id);
    expect(read.data).toEqual([]);
    const write = await a.client.from('restaurant_drafts').insert({ owner_id: b.id, step: 1, data: {} });
    expect(write.error?.code).toBe('42501');
    const update = await a.client.from('restaurant_drafts').update({ step: 4 }).eq('owner_id', b.id).select('owner_id');
    expect(update.data).toEqual([]);
    const row = await admin.from('restaurant_drafts').select('step, data').eq('owner_id', b.id).single();
    expect(row.data).toEqual({ step: 2, data: { name: 'Secret de B' } });
  });
});

describe('enregistrement d’une photo : le serveur relit les fichiers du VRAI stockage', () => {
  const alt = 'Gestion A';

  async function pair(owner: Account, restaurantId: string, format: 'webp' | 'jpg' = 'webp') {
    return { main: buildPhotoPath(restaurantId, format), thumbnail: buildPhotoPath(restaurantId, format) };
  }

  it('une photo WebP valide et sa miniature sont enregistrées avec leurs vraies dimensions', async () => {
    const paths = await pair(a, restaurantA);
    await upload(a, paths.main, await webp(1200, 800), 'image/webp');
    await upload(a, paths.thumbnail, await webp(400, 267), 'image/webp');

    const result = await registerPhoto(
      a.client as never,
      {
        actorId: a.id,
        restaurantId: restaurantA,
        mainPath: paths.main,
        thumbnailPath: paths.thumbnail,
        altText: alt,
      },
      serverPhotoRegistry,
    );

    expect(result.ok).toBe(true);
    const row = await admin
      .from('restaurant_photos')
      .select('storage_path, thumbnail_path, width, height, content_type, is_primary, alt_text')
      .eq('storage_path', paths.main)
      .single();
    expect(row.data).toEqual({
      storage_path: paths.main,
      thumbnail_path: paths.thumbnail,
      width: 1200,
      height: 800,
      content_type: 'image/webp',
      is_primary: true,
      alt_text: alt,
    });
  });

  it('un exécutable renommé en .jpg est REJETÉ et supprimé du stockage, rien n’est enregistré', async () => {
    const paths = await pair(a, restaurantA, 'jpg');
    const exe = new Uint8Array(4096);
    exe.set([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    await upload(a, paths.main, exe, 'image/jpeg');
    await upload(a, paths.thumbnail, exe, 'image/jpeg');

    const result = await registerPhoto(
      a.client as never,
      {
        actorId: a.id,
        restaurantId: restaurantA,
        mainPath: paths.main,
        thumbnailPath: paths.thumbnail,
        altText: alt,
      },
      serverPhotoRegistry,
    );

    expect(result).toEqual({ ok: false, code: 'unsupported_type' });
    const stored = await storedPaths(restaurantA);
    expect(stored).not.toContain(paths.main);
    expect(stored).not.toContain(paths.thumbnail);
    const rows = await admin.from('restaurant_photos').select('id').eq('storage_path', paths.main);
    expect(rows.data).toEqual([]);
  });

  it('un fichier trop lourd est REJETÉ et supprimé du stockage', async () => {
    const paths = await pair(a, restaurantA);
    const small = await webp(400, 267);
    const heavy = Buffer.concat([await webp(1200, 800), Buffer.alloc(1.5 * 1024 * 1024)]);
    await upload(a, paths.main, heavy, 'image/webp');
    await upload(a, paths.thumbnail, small, 'image/webp');

    const result = await registerPhoto(
      a.client as never,
      {
        actorId: a.id,
        restaurantId: restaurantA,
        mainPath: paths.main,
        thumbnailPath: paths.thumbnail,
        altText: alt,
      },
      serverPhotoRegistry,
    );

    expect(result).toEqual({ ok: false, code: 'too_large' });
    expect(await storedPaths(restaurantA)).not.toContain(paths.main);
    expect(await storedPaths(restaurantA)).not.toContain(paths.thumbnail);
  });

  it('une image plus large que 1 200 px est REJETÉE et supprimée', async () => {
    const paths = await pair(a, restaurantA);
    await upload(a, paths.main, await webp(1800, 900), 'image/webp');
    await upload(a, paths.thumbnail, await webp(400, 200), 'image/webp');

    const result = await registerPhoto(
      a.client as never,
      {
        actorId: a.id,
        restaurantId: restaurantA,
        mainPath: paths.main,
        thumbnailPath: paths.thumbnail,
        altText: alt,
      },
      serverPhotoRegistry,
    );

    expect(result).toEqual({ ok: false, code: 'invalid_dimensions' });
    expect(await storedPaths(restaurantA)).not.toContain(paths.main);
  });

  it('un fichier jamais envoyé : « missing_file »', async () => {
    const paths = await pair(a, restaurantA);

    const result = await registerPhoto(
      a.client as never,
      {
        actorId: a.id,
        restaurantId: restaurantA,
        mainPath: paths.main,
        thumbnailPath: paths.thumbnail,
        altText: alt,
      },
      serverPhotoRegistry,
    );

    expect(result).toEqual({ ok: false, code: 'missing_file' });
  });

  it('le restaurant de B : la lecture des fichiers et l’enregistrement échouent pour A', async () => {
    const paths = await pair(b, restaurantB);
    await upload(b, paths.main, await webp(800, 600), 'image/webp');
    await upload(b, paths.thumbnail, await webp(400, 300), 'image/webp');

    const result = await registerPhoto(
      a.client as never,
      {
        actorId: a.id,
        restaurantId: restaurantB,
        mainPath: paths.main,
        thumbnailPath: paths.thumbnail,
        altText: alt,
      },
      serverPhotoRegistry,
    );

    // A ne peut ni lire les fichiers de B (RLS du stockage) ni écrire dans ses photos (RLS de la base).
    expect(result.ok).toBe(false);
    const rows = await admin.from('restaurant_photos').select('id').eq('restaurant_id', restaurantB);
    expect(rows.data).toEqual([]);
  });
});

describe('huit photos au plus par restaurant, même sous des enregistrements simultanés', () => {
  it('douze enregistrements simultanés : exactement huit sont acceptés, les autres refusés ; une seule photo principale', async () => {
    const created = await insertRestaurant(a.client as never, a.id, columns('Limite') as never, 'Africa/Dakar');
    createdRestaurants.push(created);

    const pairs = await Promise.all(
      Array.from({ length: 12 }, async () => {
        const paths = { main: buildPhotoPath(created, 'webp'), thumbnail: buildPhotoPath(created, 'webp') };
        await upload(a, paths.main, await webp(800, 600), 'image/webp');
        await upload(a, paths.thumbnail, await webp(400, 300), 'image/webp');
        return paths;
      }),
    );
    // Le contrôle préalable du service lit les photos existantes : douze enregistrements le franchissent ensemble, c'est la
    // base (verrou du restaurant, limite de huit) qui tranche.
    const results = await Promise.all(
      pairs.map((paths) =>
        registerPhoto(
          a.client as never,
          { actorId: a.id, restaurantId: created, mainPath: paths.main, thumbnailPath: paths.thumbnail, altText: 'Photo' },
          serverPhotoRegistry,
        ),
      ),
    );

    const accepted = results.filter((result) => result.ok).length;
    const refused = results.filter((result) => !result.ok && result.code === 'limit_reached').length;
    expect({ accepted, refused }).toEqual({ accepted: 8, refused: 4 });
    const rows = await admin.from('restaurant_photos').select('position, is_primary').eq('restaurant_id', created);
    expect(rows.data).toHaveLength(8);
    expect(rows.data?.filter((row) => row.is_primary)).toHaveLength(1);
    expect(rows.data?.map((row) => row.position).sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // Les quatre photos refusées ne laissent aucun fichier dans le stockage.
    expect(await storedPaths(created)).toHaveLength(16);
  }, 120_000);
});

describe('F7 : le propriétaire ne publie pas un fichier que le serveur n’a pas relu', () => {
  const photoRow = (restaurantId: string, path: string, thumbnail: string) => ({
    restaurant_id: restaurantId,
    storage_path: path,
    thumbnail_path: thumbnail,
    position: 0,
    alt_text: 'Photo',
    content_type: 'image/webp',
    width: 800,
    height: 600,
    byte_size: 1000,
  });

  it('un fichier déposé directement dans son dossier ne devient pas une photo : ni insertion, ni appel de la fonction', async () => {
    const paths = { main: buildPhotoPath(restaurantA, 'webp'), thumbnail: buildPhotoPath(restaurantA, 'webp') };
    await upload(a, paths.main, await webp(800, 600), 'image/webp');
    await upload(a, paths.thumbnail, await webp(400, 300), 'image/webp');

    const direct = await a.client.from('restaurant_photos').insert(photoRow(restaurantA, paths.main, paths.thumbnail));
    expect(direct.error?.code).toBe('42501');

    const args = {
      p_actor: a.id,
      p_restaurant_id: restaurantA,
      p_storage_path: paths.main,
      p_storage_object_id: randomUUID(),
      p_thumbnail_path: paths.thumbnail,
      p_thumbnail_object_id: randomUUID(),
      p_alt_text: 'Photo',
      p_content_type: 'image/webp',
      p_width: 800,
      p_height: 600,
      p_byte_size: 1000,
    };
    const asOwner = await a.client.rpc('register_restaurant_photo', args);
    const asVisitor = await anon.rpc('register_restaurant_photo', args);
    expect(asOwner.error?.code).toBe('42501');
    expect(asVisitor.error?.code).toBe('42501');

    const rows = await admin.from('restaurant_photos').select('id').eq('storage_path', paths.main);
    expect(rows.data).toEqual([]);
    // Non enregistré : le fichier n'est lisible par personne d'autre que son propriétaire.
    expect((await anon.storage.from(BUCKET).download(paths.main)).error).not.toBeNull();
  });

  it('un fichier remplacé après la relecture (autre identifiant d’objet) est refusé par la base', async () => {
    const paths = { main: buildPhotoPath(restaurantA, 'webp'), thumbnail: buildPhotoPath(restaurantA, 'webp') };
    await upload(a, paths.main, await webp(800, 600), 'image/webp');
    await upload(a, paths.thumbnail, await webp(400, 300), 'image/webp');

    const refused = await admin.rpc('register_restaurant_photo', {
      p_actor: a.id,
      p_restaurant_id: restaurantA,
      p_storage_path: paths.main,
      p_storage_object_id: randomUUID(),
      p_thumbnail_path: paths.thumbnail,
      p_thumbnail_object_id: randomUUID(),
      p_alt_text: 'Photo',
      p_content_type: 'image/webp',
      p_width: 800,
      p_height: 600,
      p_byte_size: 1000,
    });
    expect(refused.error?.code).toBe('P0002');
    expect((await admin.from('restaurant_photos').select('id').eq('storage_path', paths.main)).data).toEqual([]);
  });

  it('le propriétaire ne remplace pas un fichier enregistré : supprimé, il ne peut plus être redéposé sous le même nom', async () => {
    const paths = { main: buildPhotoPath(restaurantA, 'webp'), thumbnail: buildPhotoPath(restaurantA, 'webp') };
    await upload(a, paths.main, await webp(800, 600), 'image/webp');
    await upload(a, paths.thumbnail, await webp(400, 300), 'image/webp');
    const registered = await registerPhoto(
      a.client as never,
      { actorId: a.id, restaurantId: restaurantA, mainPath: paths.main, thumbnailPath: paths.thumbnail, altText: 'Photo' },
      serverPhotoRegistry,
    );
    expect(registered.ok).toBe(true);

    // Il a le droit de supprimer son fichier ; le déposer de nouveau, avec un autre contenu, sous le même nom doit échouer.
    await a.client.storage.from(BUCKET).remove([paths.main]);
    const signed = await a.client.storage.from(BUCKET).createSignedUploadUrl(paths.main);
    if (signed.error) {
      expect(signed.error).not.toBeNull();
    } else {
      const sent = await anon.storage
        .from(BUCKET)
        .uploadToSignedUrl(paths.main, signed.data.token, await webp(100, 100), { contentType: 'image/webp' });
      expect(sent.error).not.toBeNull();
    }
    expect(await storedPaths(restaurantA)).not.toContain(paths.main);
  });
});
