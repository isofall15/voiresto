import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase, type LocalSupabase } from './helpers';

// Contrôle d'accès de BOUT EN BOUT, par l'API réelle (PostgREST et Storage) avec de vrais jetons de connexion :
// le test pgTAP vérifie les politiques dans la base ; celui-ci vérifie que l'API les applique bien à des clients
// connectés (restaurateurs, administrateur) et au visiteur, et que le seau de stockage applique ses limites de type
// et de taille (réglées au niveau du seau, hors de portée du SQL). Les comptes et données d'essai sont créés avec la
// clé secrète (serveur) et supprimés à la fin.
type Account = { id: string; email: string; client: SupabaseClient };

let local: LocalSupabase;
let admin: SupabaseClient;
let anon: SupabaseClient;
let owner: Account;
let other: Account;
let staff: Account; // administrateur sans aucune permission
let countryId: string;
// Localisation réelle du pays pilote (graines du prompt 13) : région, département et arrondissement de Dakar. Le Sénégal déclare ces
// trois niveaux obligatoires : un restaurant ne peut passer « actif » sans eux (déclencheur de cohérence de la localisation).
let location: { region_id: string; department_id: string; arrondissement_id: string };
let restaurantId: string;
let otherRestaurantId: string;

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const createdUsers: string[] = [];
const uploaded: { bucket: string; path: string }[] = [];

// Image WebP minimale (1 × 1 pixel) : le contenu importe peu, le type déclaré et le chemin sont ce qui est contrôlé.
const webp = Uint8Array.from(
  Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64'),
);

async function createAccount(role: 'restaurateur' | 'admin', label: string): Promise<Account> {
  const email = `${label}-${randomUUID()}@exemple.test`;
  const password = `Essai-${randomUUID()}`;
  // La gâchette d'inscription exige un nom complet dans les métadonnées : elle crée le profil et le rôle « restaurateur ».
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `Essai ${label}` },
  });
  expect(created.error, `création du compte ${label}`).toBeNull();
  const id = created.data.user!.id;
  createdUsers.push(id);

  expect(
    (await admin.from('profiles').select('id').eq('id', id).single()).error,
    'profil créé par la gâchette',
  ).toBeNull();
  // Le rôle par défaut est remplacé par celui que ce test veut éprouver.
  expect((await admin.from('user_roles').delete().eq('user_id', id)).error).toBeNull();
  expect((await admin.from('user_roles').insert({ user_id: id, role })).error).toBeNull();

  // Client de connexion JETABLE : le client « anon » du visiteur ne doit jamais porter de session (sinon il agirait
  // sous l'identité du dernier compte connecté et le test ne prouverait rien).
  const session = await createClient(local.url, local.anonKey, noSession).auth.signInWithPassword({
    email,
    password,
  });
  expect(session.error, `connexion de ${label}`).toBeNull();
  const client = createClient(local.url, local.anonKey, {
    ...noSession,
    global: { headers: { Authorization: `Bearer ${session.data.session!.access_token}` } },
  });
  return { id, email, client };
}

function newRestaurant(ownerId: string, slug: string) {
  return {
    owner_id: ownerId,
    slug,
    name: `Essai ${slug}`,
    country_id: countryId,
    ...location,
    neighborhood: 'Plateau',
    phone_country_code: '221',
    phone_number: '771234567',
    latitude: 14.6928,
    longitude: -17.4467,
  };
}

beforeAll(async () => {
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
  anon = createClient(local.url, local.anonKey, noSession);

  const country = await anon.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'le visiteur lit les pays (référentiel public)').toBeNull();
  countryId = country.data!.id;

  const chain = await admin
    .from('administrative_regions')
    .select('id, code')
    .in('code', ['SN01', 'SN0101', 'SN010101']);
  expect(
    chain.error,
    'lecture de la localisation de Dakar (données de départ du pays pilote)',
  ).toBeNull();
  const idOf = (code: string) => chain.data!.find((row) => row.code === code)!.id as string;
  location = {
    region_id: idOf('SN01'),
    department_id: idOf('SN0101'),
    arrondissement_id: idOf('SN010101'),
  };

  owner = await createAccount('restaurateur', 'proprietaire');
  other = await createAccount('restaurateur', 'autre');
  staff = await createAccount('admin', 'administrateur');

  const mine = await owner.client
    .from('restaurants')
    .insert(newRestaurant(owner.id, `api-${randomUUID().slice(0, 8)}`))
    .select('id')
    .single();
  expect(mine.error, 'un restaurateur crée son restaurant').toBeNull();
  restaurantId = mine.data!.id;
  const theirs = await other.client
    .from('restaurants')
    .insert(newRestaurant(other.id, `api-${randomUUID().slice(0, 8)}`))
    .select('id')
    .single();
  expect(theirs.error).toBeNull();
  otherRestaurantId = theirs.data!.id;
}, 120_000);

afterAll(async () => {
  for (const file of uploaded) await admin.storage.from(file.bucket).remove([file.path]);
  const restaurants = [restaurantId, otherRestaurantId].filter(Boolean);
  if (restaurants.length > 0) {
    await admin.from('payments').delete().in('restaurant_id', restaurants);
    await admin.from('subscriptions').delete().in('restaurant_id', restaurants);
    await admin.from('restaurants').delete().in('id', restaurants);
  }
  for (const id of createdUsers) {
    await admin.from('user_roles').delete().eq('user_id', id);
    await admin.from('profiles').delete().eq('id', id);
    await admin.auth.admin.deleteUser(id);
  }
}, 120_000);

describe('restaurateur : seulement ses propres restaurants', () => {
  it('lit le sien et ne voit pas celui d’un autre', async () => {
    const own = await owner.client.from('restaurants').select('id, status, is_publicly_visible');
    expect(own.error).toBeNull();
    expect(own.data?.map((row) => row.id)).toEqual([restaurantId]);
    expect(own.data?.[0]).toMatchObject({ status: 'draft', is_publicly_visible: false });

    const foreign = await owner.client.from('restaurants').select('id').eq('id', otherRestaurantId);
    expect(foreign.error).toBeNull();
    expect(foreign.data).toEqual([]);
  });

  it('modifie les champs autorisés de sa fiche, pas celle d’un autre', async () => {
    const ok = await owner.client
      .from('restaurants')
      .update({ name: 'Nouveau nom' })
      .eq('id', restaurantId)
      .select('name');
    expect(ok.error).toBeNull();
    expect(ok.data).toEqual([{ name: 'Nouveau nom' }]);

    const foreign = await owner.client
      .from('restaurants')
      .update({ name: 'Piraté' })
      .eq('id', otherRestaurantId)
      .select('name');
    expect(foreign.error).toBeNull();
    expect(foreign.data).toEqual([]); // aucune ligne visible : rien n'est modifié
  });

  it('ne s’attribue pas la propriété d’un restaurant et ne crée pas pour autrui', async () => {
    const forged = await owner.client
      .from('restaurants')
      .insert(newRestaurant(other.id, `api-${randomUUID().slice(0, 8)}`));
    expect(forged.error?.code).toBe('42501');

    const steal = await owner.client
      .from('restaurants')
      .update({ owner_id: owner.id })
      .eq('id', otherRestaurantId);
    expect(steal.error?.code).toBe('42501'); // colonne sans privilège
  });

  it('ne modifie ni le statut, ni la visibilité, ni la date de publication', async () => {
    for (const patch of [
      { status: 'active' },
      { is_publicly_visible: true },
      { published_at: new Date().toISOString() },
    ]) {
      const result = await owner.client.from('restaurants').update(patch).eq('id', restaurantId);
      expect(result.error?.code, JSON.stringify(patch)).toBe('42501');
    }
    const stored = await admin
      .from('restaurants')
      .select('status, is_publicly_visible')
      .eq('id', restaurantId)
      .single();
    expect(stored.data).toMatchObject({ status: 'draft', is_publicly_visible: false });
  });

  it('ne s’attribue aucun rôle ni aucune permission', async () => {
    for (const role of ['admin', 'superadmin']) {
      const result = await owner.client.from('user_roles').insert({ user_id: owner.id, role });
      expect(result.error?.code, role).toBe('42501');
    }
    const permission = await owner.client
      .from('user_permissions')
      .insert({ user_id: owner.id, permission_code: 'audit:read' });
    expect(permission.error).not.toBeNull();
    const roles = await admin.from('user_roles').select('role').eq('user_id', owner.id);
    expect(roles.data?.map((row) => row.role)).toEqual(['restaurateur']);
  });

  it('lit ses paiements mais pas ceux d’un autre, et n’écrit aucun paiement', async () => {
    const subscription = await admin
      .from('subscriptions')
      .select('id')
      .eq('restaurant_id', restaurantId)
      .single();
    const otherSubscription = await admin
      .from('subscriptions')
      .select('id')
      .eq('restaurant_id', otherRestaurantId)
      .single();
    const base = {
      purpose: 'subscription',
      amount_minor: 3000,
      currency_code: 'XOF',
      provider_code: 'wave',
      status: 'failed',
    };
    expect(
      (
        await admin
          .from('payments')
          .insert({ ...base, restaurant_id: restaurantId, subscription_id: subscription.data!.id })
      ).error,
    ).toBeNull();
    expect(
      (
        await admin.from('payments').insert({
          ...base,
          restaurant_id: otherRestaurantId,
          subscription_id: otherSubscription.data!.id,
        })
      ).error,
    ).toBeNull();

    const mine = await owner.client.from('payments').select('restaurant_id');
    expect(mine.error).toBeNull();
    expect(mine.data).toEqual([{ restaurant_id: restaurantId }]);

    const write = await owner.client
      .from('payments')
      .insert({ ...base, restaurant_id: restaurantId });
    expect(write.error?.code).toBe('42501');
    const amount = await owner.client
      .from('payments')
      .update({ amount_minor: 1 })
      .eq('restaurant_id', restaurantId);
    expect(amount.error?.code).toBe('42501');
  });

  it('ne modifie ni le statut ni le montant de son abonnement', async () => {
    const status = await owner.client
      .from('subscriptions')
      .update({ status: 'active' })
      .eq('restaurant_id', restaurantId)
      .select('status');
    expect(status.error).toBeNull();
    expect(status.data).toEqual([]); // aucune politique de modification pour lui : aucune ligne modifiable
    const amount = await owner.client
      .from('subscriptions')
      .update({ amount_minor: 1 })
      .eq('restaurant_id', restaurantId);
    expect(amount.error?.code).toBe('42501');
  });

  it('lit ses notifications et ne marque comme lue que la sienne', async () => {
    const mine = await admin
      .from('notifications')
      .insert({ user_id: owner.id, type: 'payment_succeeded' })
      .select('id')
      .single();
    const theirs = await admin
      .from('notifications')
      .insert({ user_id: other.id, type: 'payment_succeeded' })
      .select('id')
      .single();
    const own = await owner.client.from('notifications').select('id');
    expect(own.data).toEqual([{ id: mine.data!.id }]);

    const read = await owner.client
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', mine.data!.id)
      .select('id');
    expect(read.data).toEqual([{ id: mine.data!.id }]);
    const foreign = await owner.client
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', theirs.data!.id)
      .select('id');
    expect(foreign.data).toEqual([]);
    const forged = await owner.client
      .from('notifications')
      .insert({ user_id: owner.id, type: 'payment_failed' });
    expect(forged.error?.code).toBe('42501');
  });
});

describe('administrateur sans permission', () => {
  it('ne lit rien de ce que ses permissions n’autorisent pas', async () => {
    for (const table of [
      'restaurants',
      'payments',
      'subscriptions',
      'audit_logs',
      'webhook_events',
      'platform_settings',
    ]) {
      const result = await staff.client.from(table).select('*', { count: 'exact', head: true });
      expect(result.error, table).toBeNull();
      expect(result.count, table).toBe(0);
    }
    const profiles = await staff.client.from('profiles').select('id');
    expect(profiles.data?.map((row) => row.id)).toEqual([staff.id]); // son propre profil seulement
  });

  it('ne gère ni les rôles, ni les tarifs, ni la géographie', async () => {
    expect(
      (await staff.client.from('user_roles').insert({ user_id: other.id, role: 'admin' })).error
        ?.code,
    ).toBe('42501');
    expect(
      (
        await staff.client.from('pricing_plans').insert({
          plan_code: 'restaurant_base',
          currency_code: 'XOF',
          amount_minor: 1,
          period_months: 12,
          effective_from: '2030-01-01T00:00:00Z',
          is_active: true,
        })
      ).error?.code,
    ).toBe('42501');
    const geography = await staff.client
      .from('countries')
      .update({ is_active: true })
      .eq('id', countryId)
      .select('id');
    expect(geography.data).toEqual([]);
  });
});

describe('visiteur : seulement les restaurants éligibles, par les vues publiques', () => {
  it('ne lit aucune table de base sensible', async () => {
    for (const table of [
      'restaurants',
      'profiles',
      'payments',
      'subscriptions',
      'user_roles',
      'notifications',
      'audit_logs',
    ]) {
      const result = await anon.from(table).select('*').limit(1);
      expect(result.error?.code, table).toBe('42501');
    }
  });

  it('ne voit pas un restaurant en brouillon ; le voit une fois actif et abonné ; plus une fois échu ou suspendu', async () => {
    const visible = async () =>
      (await anon.from('public_restaurants').select('id').eq('id', restaurantId)).data?.length ??
      -1;

    expect(await visible()).toBe(0); // brouillon

    const now = Date.now();
    expect(
      (await admin.from('restaurants').update({ status: 'active' }).eq('id', restaurantId)).error,
    ).toBeNull();
    expect(await visible()).toBe(0); // actif mais abonnement en attente

    const activate = (expiresAt: number) =>
      admin
        .from('subscriptions')
        .update({
          status: 'active',
          amount_minor: 3000,
          currency_code: 'XOF',
          started_at: new Date(now - 86_400_000).toISOString(),
          expires_at: new Date(expiresAt).toISOString(),
        })
        .eq('restaurant_id', restaurantId);
    expect((await activate(now + 30 * 86_400_000)).error).toBeNull();
    expect(await visible()).toBe(1); // éligible

    const columns = await anon
      .from('public_restaurants')
      .select('*')
      .eq('id', restaurantId)
      .single();
    expect(columns.data).not.toHaveProperty('status');
    expect(columns.data).not.toHaveProperty('owner_id');
    expect(columns.data).not.toHaveProperty('is_publicly_visible');

    expect((await activate(now - 3_600_000)).error).toBeNull();
    expect(await visible()).toBe(0); // abonnement échu dans le temps, même si son statut est encore « actif »

    expect((await activate(now + 30 * 86_400_000)).error).toBeNull();
    expect(await visible()).toBe(1);
    expect(
      (await admin.from('restaurants').update({ status: 'suspended' }).eq('id', restaurantId))
        .error,
    ).toBeNull();
    expect(await visible()).toBe(0); // suspendu
    expect(
      (await admin.from('restaurants').update({ status: 'active' }).eq('id', restaurantId)).error,
    ).toBeNull();
    expect(await visible()).toBe(1);
  });

  it('lit les tarifs actifs et les référentiels, jamais une version inactive', async () => {
    const plans = await anon.from('pricing_plans').select('currency_code, amount_minor, is_active');
    expect(plans.error).toBeNull();
    expect(plans.data?.length).toBeGreaterThan(0);
    expect(plans.data?.every((plan) => plan.is_active)).toBe(true);
  });
});

describe('stockage : seaux privés, chemins imposés, limites de type et de taille', () => {
  const photo = () => `${restaurantId}/${randomUUID()}.webp`;

  async function upload(
    client: SupabaseClient,
    bucket: string,
    path: string,
    body: Blob | Uint8Array,
    contentType = 'image/webp',
  ) {
    const result = await client.storage.from(bucket).upload(path, body, { contentType });
    if (!result.error) uploaded.push({ bucket, path });
    return result;
  }

  it('le propriétaire envoie une image dans le dossier de son restaurant', async () => {
    const result = await upload(owner.client, 'restaurant-photos', photo(), webp);
    expect(result.error).toBeNull();
    const menu = await upload(owner.client, 'menu-photos', photo(), webp);
    expect(menu.error).toBeNull();
  });

  it('refuse un envoi dans le dossier d’un autre restaurant', async () => {
    const result = await upload(
      owner.client,
      'restaurant-photos',
      `${otherRestaurantId}/${randomUUID()}.webp`,
      webp,
    );
    expect(result.error).not.toBeNull();
    const visitor = await upload(anon, 'restaurant-photos', photo(), webp);
    expect(visitor.error).not.toBeNull();
    const staffUpload = await upload(staff.client, 'restaurant-photos', photo(), webp);
    expect(staffUpload.error).not.toBeNull();
  });

  it('refuse un nom choisi librement, un sous-dossier et une extension non prévue', async () => {
    for (const name of ['evil.webp', 'photo 1.webp', `sous/${randomUUID()}.webp`]) {
      const result = await upload(
        owner.client,
        'restaurant-photos',
        `${restaurantId}/${name}`,
        webp,
      );
      expect(result.error, name).not.toBeNull();
    }
    const svg = await upload(
      owner.client,
      'restaurant-photos',
      `${restaurantId}/${randomUUID()}.svg`,
      webp,
      'image/svg+xml',
    );
    expect(svg.error).not.toBeNull();
  });

  it('applique les limites du seau : type MIME et poids', async () => {
    const text = await upload(
      owner.client,
      'restaurant-photos',
      photo(),
      new Blob(['pas une image']),
      'text/plain',
    );
    expect(text.error).not.toBeNull();
    const html = await upload(
      owner.client,
      'restaurant-photos',
      `${restaurantId}/${randomUUID()}.png`,
      new Blob(['<script>alert(1)</script>']),
      'text/html',
    );
    expect(html.error).not.toBeNull();
    const heavy = await upload(
      owner.client,
      'restaurant-photos',
      photo(),
      new Uint8Array(5 * 1024 * 1024 + 1),
    );
    expect(heavy.error).not.toBeNull();
  });

  it('n’écrase jamais un fichier existant', async () => {
    const path = photo();
    expect((await upload(owner.client, 'restaurant-photos', path, webp)).error).toBeNull();
    const overwrite = await owner.client.storage
      .from('restaurant-photos')
      .upload(path, webp, { contentType: 'image/webp', upsert: true });
    expect(overwrite.error).not.toBeNull();
  });

  it('lit les images d’un restaurant éligible pour tous, d’un brouillon pour son propriétaire seulement', async () => {
    const path = photo();
    expect((await upload(owner.client, 'restaurant-photos', path, webp)).error).toBeNull();
    const otherPath = `${otherRestaurantId}/${randomUUID()}.webp`;
    expect(
      (
        await admin.storage
          .from('restaurant-photos')
          .upload(otherPath, webp, { contentType: 'image/webp' })
      ).error,
    ).toBeNull();
    uploaded.push({ bucket: 'restaurant-photos', path: otherPath });

    // Déposée mais pas encore enregistrée comme photo : seul son propriétaire la lit (campagne d'attaque, constat F3).
    expect((await anon.storage.from('restaurant-photos').download(path)).error).not.toBeNull();
    expect((await other.client.storage.from('restaurant-photos').download(path)).error).not.toBeNull();
    expect((await owner.client.storage.from('restaurant-photos').download(path)).error).toBeNull();
    const registered = await admin.from('restaurant_photos').insert({
      restaurant_id: restaurantId,
      storage_path: path,
      position: 0,
      is_primary: true,
      alt_text: 'Essai',
      content_type: 'image/webp',
      width: 1,
      height: 1,
      byte_size: webp.length,
    });
    expect(registered.error).toBeNull();

    // Le restaurant de l'essai est éligible (actif, abonné) : le visiteur lit son image enregistrée.
    expect((await anon.storage.from('restaurant-photos').download(path)).error).toBeNull();
    // Le brouillon d'un autre n'est lisible que par son propriétaire.
    expect((await anon.storage.from('restaurant-photos').download(otherPath)).error).not.toBeNull();
    expect(
      (await owner.client.storage.from('restaurant-photos').download(otherPath)).error,
    ).not.toBeNull();
    expect(
      (await other.client.storage.from('restaurant-photos').download(otherPath)).error,
    ).toBeNull();

    // Suspendu : l'image n'est plus publique, mais reste lisible par son propriétaire.
    expect(
      (await admin.from('restaurants').update({ status: 'suspended' }).eq('id', restaurantId))
        .error,
    ).toBeNull();
    expect((await anon.storage.from('restaurant-photos').download(path)).error).not.toBeNull();
    expect((await owner.client.storage.from('restaurant-photos').download(path)).error).toBeNull();
    // Et le propriétaire ne peut plus rien y ajouter.
    expect((await upload(owner.client, 'restaurant-photos', photo(), webp)).error).not.toBeNull();
    expect(
      (await admin.from('restaurants').update({ status: 'active' }).eq('id', restaurantId)).error,
    ).toBeNull();
  });

  it('supprime ses propres images, pas celles d’un autre', async () => {
    const mine = photo();
    expect((await upload(owner.client, 'restaurant-photos', mine, webp)).error).toBeNull();
    const foreign = await other.client.storage.from('restaurant-photos').remove([mine]);
    expect(foreign.data ?? []).toHaveLength(0); // aucune ligne visible : rien n'est supprimé

    const own = await owner.client.storage.from('restaurant-photos').remove([mine]);
    expect(own.error).toBeNull();
    expect(own.data).toHaveLength(1);
  });

  it('plafonne les fichiers d’un restaurant, même avec une adresse d’envoi obtenue à l’avance', async () => {
    // Campagne d'attaque, constat F3. Dossier du brouillon de l'autre propriétaire, rempli par le serveur.
    const bucket = 'restaurant-photos';
    const inFolder = () => `${otherRestaurantId}/${randomUUID()}.webp`;
    const early = inFolder();
    const signed = await other.client.storage.from(bucket).createSignedUploadUrl(early);
    expect(signed.error).toBeNull();

    const present = await admin.storage.from(bucket).list(otherRestaurantId, { limit: 100 });
    const missing = Array.from({ length: 60 - (present.data?.length ?? 0) }, inFolder);
    for (let start = 0; start < missing.length; start += 10) {
      const batch = await Promise.all(missing.slice(start, start + 10).map((path) => upload(admin, bucket, path, webp)));
      expect(batch.map((result) => result.error)).toEqual(batch.map(() => null));
    }

    const late = await other.client.storage.from(bucket).uploadToSignedUrl(early, signed.data!.token, webp, { contentType: 'image/webp' });
    if (!late.error) uploaded.push({ bucket, path: early });
    expect(late.error).not.toBeNull();
    expect((await upload(other.client, bucket, inFolder(), webp)).error).not.toBeNull();
    expect((await other.client.storage.from(bucket).createSignedUploadUrl(inFolder())).error).not.toBeNull();
    expect((await admin.storage.from(bucket).list(otherRestaurantId, { limit: 100 })).data).toHaveLength(60);
  });
});
