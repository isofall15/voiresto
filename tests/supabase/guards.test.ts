import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  holdsPermission,
  loadIdentity,
  ownsRestaurant,
  type DbClient,
  type Identity,
} from '@/lib/security/identity';
import { PERMISSION_CODES, type PermissionCode } from '@/lib/security/permissions';
import type { Database } from '@/lib/supabase/database.types';
import { localSupabase, type LocalSupabase } from './helpers';

// Les gardes (src/lib/security/guards.ts) décident à partir de src/lib/security/identity.ts, avec le client Supabase de
// l'utilisateur. Ce test les confronte à la VRAIE base et à sa RLS, avec de vrais jetons de connexion :
//  1. les rôles, l'état du compte et la propriété lus par l'application sont ceux de la base ;
//  2. DIFFÉRENTIEL : pour chaque permission sondée, la décision de l'application égale l'effet réel de la RLS (une
//     table que seule cette permission ouvre est lisible si et seulement si l'application dit « permission détenue »).
// Les comptes et données d'essai sont créés avec la clé secrète (serveur) et supprimés à la fin.
type Account = { id: string; client: DbClient };
type Role = Database['public']['Enums']['app_role'];

let local: LocalSupabase;
let admin: SupabaseClient<Database>;
const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const users: string[] = [];
const restaurants: string[] = [];

let owner: Account;
let other: Account;
let auditor: Account; // administrateur : audit:read, payments:read_all
let manager: Account; // administrateur : restaurants:read_all, users:read, ads:manage, settings:manage
let superadmin: Account;
let suspended: Account; // administrateur suspendu : conserve ses permissions inscrites, mais plus aucun droit
let restaurantId: string;
let otherRestaurantId: string;

async function createAccount(
  label: string,
  role: Role,
  permissions: PermissionCode[] = [],
  active = true,
): Promise<Account> {
  const email = `${label}-${randomUUID()}@exemple.test`;
  const password = `Essai-${randomUUID()}`;
  // La gâchette d'inscription exige un nom complet dans les métadonnées : elle crée le profil et le rôle « restaurateur ».
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `Essai ${label}` },
  });
  expect(created.error, label).toBeNull();
  const id = created.data.user!.id;
  users.push(id);

  expect(
    (await admin.from('profiles').update({ is_active: active }).eq('id', id)).error,
    'état du profil créé par la gâchette',
  ).toBeNull();
  // Le rôle par défaut est remplacé par celui que ce test veut éprouver.
  expect((await admin.from('user_roles').delete().eq('user_id', id)).error).toBeNull();
  expect((await admin.from('user_roles').insert({ user_id: id, role })).error).toBeNull();
  for (const permission_code of permissions) {
    expect(
      (await admin.from('user_permissions').insert({ user_id: id, permission_code })).error,
      permission_code,
    ).toBeNull();
  }

  const session = await createClient<Database>(
    local.url,
    local.anonKey,
    noSession,
  ).auth.signInWithPassword({ email, password });
  expect(session.error, label).toBeNull();
  const client = createClient<Database>(local.url, local.anonKey, {
    ...noSession,
    global: { headers: { Authorization: `Bearer ${session.data.session!.access_token}` } },
  });
  return { id, client };
}

async function createRestaurant(ownerId: string, countryId: string): Promise<string> {
  const { data, error } = await admin
    .from('restaurants')
    .insert({
      owner_id: ownerId,
      slug: `garde-${randomUUID().slice(0, 8)}`,
      name: 'Essai garde',
      country_id: countryId,
      neighborhood: 'Plateau',
      phone_country_code: '221',
      phone_number: '771234567',
      timezone: 'Africa/Dakar',
      latitude: 14.6928,
      longitude: -17.4467,
    })
    .select('id')
    .single();
  expect(error).toBeNull();
  restaurants.push(data!.id);
  return data!.id;
}

beforeAll(async () => {
  local = localSupabase();
  admin = createClient<Database>(local.url, local.serviceKey, noSession);

  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error).toBeNull();

  owner = await createAccount('proprietaire', 'restaurateur');
  other = await createAccount('autre', 'restaurateur');
  auditor = await createAccount('auditeur', 'admin', ['audit:read', 'payments:read_all']);
  manager = await createAccount('gestionnaire', 'admin', [
    'restaurants:read_all',
    'users:read',
    'ads:manage',
    'settings:manage',
  ]);
  superadmin = await createAccount('super', 'superadmin');
  suspended = await createAccount('suspendu', 'admin', ['audit:read', 'users:read'], false);

  restaurantId = await createRestaurant(owner.id, country.data!.id);
  otherRestaurantId = await createRestaurant(other.id, country.data!.id);

  // Données que SEULE la permission correspondante ouvre (voir les politiques RLS, supabase/migrations/…2301*).
  const subscription = await admin
    .from('subscriptions')
    .select('id')
    .eq('restaurant_id', otherRestaurantId)
    .single();
  expect(
    (await admin.from('audit_logs').insert({ action: 'essai.garde', resource_type: 'essai' }))
      .error,
  ).toBeNull();
  expect(
    (
      await admin
        .from('webhook_events')
        .insert({ provider_code: 'wave', provider_event_id: `evt-${randomUUID()}` })
    ).error,
  ).toBeNull();
  expect(
    (
      await admin.from('payments').insert({
        restaurant_id: otherRestaurantId,
        subscription_id: subscription.data!.id,
        purpose: 'subscription',
        amount_minor: 3000,
        currency_code: 'XOF',
        provider_code: 'wave',
        status: 'failed',
      })
    ).error,
  ).toBeNull();
  expect(
    (
      await admin.from('advertisements').insert({
        advertiser_name: 'Essai',
        title: 'Brouillon essai',
        target_url: 'https://exemple.test/essai',
        placement_code: 'home_top',
        starts_at: new Date(Date.now() - 86_400_000).toISOString(),
        ends_at: new Date(Date.now() + 86_400_000).toISOString(),
        status: 'draft',
      })
    ).error,
  ).toBeNull();
  expect(
    (
      await admin
        .from('platform_settings')
        .upsert({ key: 'essai.garde', value: '1', is_sensitive: false })
    ).error,
  ).toBeNull();
}, 120_000);

afterAll(async () => {
  await admin.from('platform_settings').delete().eq('key', 'essai.garde');
  await admin.from('advertisements').delete().eq('title', 'Brouillon essai');
  await admin.from('webhook_events').delete().like('provider_event_id', 'evt-%');
  if (restaurants.length > 0) {
    await admin.from('payments').delete().in('restaurant_id', restaurants);
    await admin.from('subscriptions').delete().in('restaurant_id', restaurants);
    await admin.from('restaurants').delete().in('id', restaurants);
  }
  for (const id of users) {
    await admin.from('user_permissions').delete().eq('user_id', id);
    await admin.from('user_roles').delete().eq('user_id', id);
    await admin.from('profiles').delete().eq('id', id);
    await admin.auth.admin.deleteUser(id);
  }
}, 120_000);

const allCodes = (held: PermissionCode[]) =>
  PERMISSION_CODES.filter((code) => !held.includes(code));

async function identityOf(account: Account): Promise<Identity> {
  return loadIdentity(account.client, account.id);
}

describe('loadIdentity : rôles et état du compte lus dans la vraie base', () => {
  it('lit les rôles de chaque identité', async () => {
    expect(await identityOf(owner)).toEqual({ active: true, roles: ['restaurateur'] });
    expect(await identityOf(auditor)).toEqual({ active: true, roles: ['admin'] });
    expect(await identityOf(superadmin)).toEqual({ active: true, roles: ['superadmin'] });
  });

  it('un compte suspendu est inactif', async () => {
    expect((await identityOf(suspended)).active).toBe(false);
  });
});

describe('holdsPermission : décisions sur le catalogue complet', () => {
  it('un restaurateur ne détient aucune des 25 permissions', async () => {
    const identity = await identityOf(owner);
    for (const code of PERMISSION_CODES)
      expect(await holdsPermission(owner.client, owner.id, identity, code), code).toBe(false);
  });

  it('un administrateur ne détient que les permissions accordées une à une', async () => {
    const identity = await identityOf(auditor);
    const held: PermissionCode[] = ['audit:read', 'payments:read_all'];

    for (const code of held)
      expect(await holdsPermission(auditor.client, auditor.id, identity, code), code).toBe(true);
    for (const code of allCodes(held))
      expect(await holdsPermission(auditor.client, auditor.id, identity, code), code).toBe(false);
  });

  it('le superadministrateur détient les 25 permissions du catalogue', async () => {
    const identity = await identityOf(superadmin);
    for (const code of PERMISSION_CODES)
      expect(await holdsPermission(superadmin.client, superadmin.id, identity, code), code).toBe(
        true,
      );
  });

  it('un administrateur suspendu ne détient plus rien, bien que ses permissions soient inscrites', async () => {
    const identity = await identityOf(suspended);
    const rows = await suspended.client
      .from('user_permissions')
      .select('permission_code')
      .eq('user_id', suspended.id);
    expect(rows.data?.length).toBe(2);

    for (const code of ['audit:read', 'users:read'] as const) {
      expect(await holdsPermission(suspended.client, suspended.id, identity, code), code).toBe(
        false,
      );
    }
  });
});

describe('ownsRestaurant : propriété lue dans la vraie base', () => {
  it('le propriétaire est reconnu, jamais un autre ni un administrateur', async () => {
    expect(await ownsRestaurant(owner.client, owner.id, restaurantId)).toBe(true);
    expect(await ownsRestaurant(other.client, other.id, otherRestaurantId)).toBe(true);
    expect(await ownsRestaurant(other.client, other.id, restaurantId)).toBe(false);
    expect(await ownsRestaurant(owner.client, owner.id, otherRestaurantId)).toBe(false);
    // Un administrateur qui voit tous les restaurants (restaurants:read_all) n'en est pas propriétaire pour autant.
    expect(await ownsRestaurant(manager.client, manager.id, restaurantId)).toBe(false);
    expect(await ownsRestaurant(superadmin.client, superadmin.id, restaurantId)).toBe(false);
  });

  it('un restaurant inexistant n’appartient à personne', async () => {
    expect(await ownsRestaurant(owner.client, owner.id, randomUUID())).toBe(false);
  });
});

describe('différentiel : la décision de l’application égale l’effet réel de la RLS', () => {
  /** Nombre de lignes que la RLS rend visibles à ce compte dans la table que SEULE cette permission ouvre. */
  const probes: Array<{
    code: PermissionCode;
    visibleRows: (account: Account) => Promise<number>;
  }> = [
    {
      code: 'audit:read',
      visibleRows: async (a) =>
        (await a.client.from('audit_logs').select('id').eq('action', 'essai.garde')).data?.length ??
        0,
    },
    {
      code: 'webhooks:read',
      visibleRows: async (a) =>
        (await a.client.from('webhook_events').select('id').like('provider_event_id', 'evt-%')).data
          ?.length ?? 0,
    },
    {
      code: 'payments:read_all',
      visibleRows: async (a) =>
        (await a.client.from('payments').select('id').eq('restaurant_id', otherRestaurantId)).data
          ?.length ?? 0,
    },
    {
      code: 'subscriptions:read_all',
      visibleRows: async (a) =>
        (await a.client.from('subscriptions').select('id').eq('restaurant_id', otherRestaurantId))
          .data?.length ?? 0,
    },
    {
      code: 'restaurants:read_all',
      visibleRows: async (a) =>
        (await a.client.from('restaurants').select('id').eq('id', otherRestaurantId)).data
          ?.length ?? 0,
    },
    {
      code: 'users:read',
      visibleRows: async (a) =>
        (await a.client.from('profiles').select('id').eq('id', other.id)).data?.length ?? 0,
    },
    {
      code: 'ads:manage',
      visibleRows: async (a) =>
        (await a.client.from('advertisements').select('id').eq('title', 'Brouillon essai')).data
          ?.length ?? 0,
    },
    {
      code: 'settings:manage',
      visibleRows: async (a) =>
        (await a.client.from('platform_settings').select('key').eq('key', 'essai.garde')).data
          ?.length ?? 0,
    },
  ];

  const accounts: Array<[string, () => Account]> = [
    ['restaurateur', () => owner],
    ['administrateur « audit »', () => auditor],
    ['administrateur « gestion »', () => manager],
    ['superadministrateur', () => superadmin],
    ['administrateur suspendu', () => suspended],
  ];

  it.each(accounts)(
    '%s : mêmes décisions que la RLS pour les huit permissions sondées',
    async (_label, pick) => {
      const account = pick();
      const identity = await identityOf(account);

      for (const { code, visibleRows } of probes) {
        const decided = await holdsPermission(account.client, account.id, identity, code);
        const effective = (await visibleRows(account)) > 0;
        expect(
          decided,
          `${code} : l’application dit ${decided}, la RLS rend ${effective ? 'les lignes' : 'rien'}`,
        ).toBe(effective);
      }
    },
  );

  it('la sonde est discriminante : au moins un compte voit des lignes et au moins un n’en voit pas, pour chaque permission', async () => {
    for (const { code, visibleRows } of probes) {
      const counts = await Promise.all([owner, auditor, manager, superadmin].map(visibleRows));
      expect(
        counts.some((count) => count > 0),
        `${code} : personne ne voit la ligne`,
      ).toBe(true);
      expect(
        counts.some((count) => count === 0),
        `${code} : tout le monde voit la ligne`,
      ).toBe(true);
    }
  });
});
