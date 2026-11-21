import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase, type LocalSupabase } from './helpers';

// « Mon profil » (prompt 11) de BOUT EN BOUT, par l'API réelle (PostgREST) avec de vrais jetons de connexion : un utilisateur
// lit et modifie SON profil, et seulement le sien. Les requêtes sont celles de l'application (src/features/profile). Le test
// pgTAP (25-profile-self-service.test.sql) vérifie les politiques dans la base ; celui-ci vérifie que l'API les applique à
// des clients connectés. Les comptes d'essai sont créés avec la clé secrète (serveur) et supprimés à la fin.
type Account = { id: string; email: string; client: SupabaseClient };

let local: LocalSupabase;
let admin: SupabaseClient;
let alice: Account;
let bob: Account;
const createdUsers: string[] = [];

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;

async function createAccount(label: string, phone?: string): Promise<Account> {
  const email = `${label}-${randomUUID()}@exemple.test`;
  const password = `Essai-${randomUUID()}`;
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `Essai ${label}`, ...(phone ? { phone } : {}) },
  });
  expect(created.error, `création du compte ${label}`).toBeNull();
  const id = created.data.user!.id;
  createdUsers.push(id);

  // Client de connexion JETABLE : chaque compte a sa propre session.
  const client = createClient(local.url, local.anonKey, noSession);
  const session = await client.auth.signInWithPassword({ email, password });
  expect(session.error, `connexion de ${label}`).toBeNull();
  return { id, email, client };
}

async function profileOf(id: string) {
  const { data, error } = await admin
    .from('profiles')
    .select('full_name, email, phone, preferred_locale, is_active')
    .eq('id', id)
    .single();
  expect(error).toBeNull();
  expect(data).not.toBeNull();
  return data!;
}

beforeAll(async () => {
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
  alice = await createAccount('alice', '+221771234567');
  bob = await createAccount('bob');
}, 60_000);

afterAll(async () => {
  for (const id of createdUsers) await admin.auth.admin.deleteUser(id);
});

describe('profil : lecture', () => {
  it('chacun lit son propre profil (nom, e-mail, téléphone, langue)', async () => {
    const { data, error } = await alice.client
      .from('profiles')
      .select('full_name, email, phone, preferred_locale')
      .eq('id', alice.id)
      .single();

    expect(error).toBeNull();
    expect(data).toEqual({
      full_name: 'Essai alice',
      email: alice.email,
      phone: '+221771234567',
      preferred_locale: 'fr',
    });
  });

  it('personne ne lit le profil d’un autre : par identifiant, par adresse e-mail ou en liste', async () => {
    const byId = await alice.client.from('profiles').select('id').eq('id', bob.id);
    const byEmail = await alice.client.from('profiles').select('id').eq('email', bob.email);
    const list = await alice.client.from('profiles').select('id');

    expect(byId.error).toBeNull();
    expect(byId.data).toEqual([]);
    expect(byEmail.data).toEqual([]);
    expect(list.data).toEqual([{ id: alice.id }]);
  });

  it('un visiteur sans session ne lit aucun profil', async () => {
    const visitor = createClient(local.url, local.anonKey, noSession);

    const { data, error } = await visitor.from('profiles').select('id');

    // Soit une erreur d'autorisation, soit aucune ligne : jamais un profil.
    expect(error !== null || (data ?? []).length === 0).toBe(true);
    expect(data ?? []).toEqual([]);
  });
});

describe('profil : modification', () => {
  it('chacun modifie son propre profil, avec la requête exacte de l’application', async () => {
    const { data, error } = await alice.client
      .from('profiles')
      .update({ full_name: 'Alice Fall', phone: '+221761112233', preferred_locale: 'en' })
      .eq('id', alice.id)
      .select('id')
      .maybeSingle();

    expect(error).toBeNull();
    expect(data).toEqual({ id: alice.id });
    expect(await profileOf(alice.id)).toMatchObject({
      full_name: 'Alice Fall',
      phone: '+221761112233',
      preferred_locale: 'en',
    });
  });

  it('le téléphone peut être supprimé (facultatif)', async () => {
    const { error } = await alice.client.from('profiles').update({ phone: null }).eq('id', alice.id);

    expect(error).toBeNull();
    expect((await profileOf(alice.id)).phone).toBeNull();
  });

  it('modifier le profil d’un autre ne change AUCUNE ligne : « introuvable », le profil visé est intact', async () => {
    const before = await profileOf(bob.id);

    const { data, error } = await alice.client
      .from('profiles')
      .update({ full_name: 'Piraté', phone: '+221700000000', preferred_locale: 'ar' })
      .eq('id', bob.id)
      .select('id')
      .maybeSingle();

    expect(error).toBeNull();
    expect(data).toBeNull();
    expect(await profileOf(bob.id)).toEqual(before);
  });

  it('une requête sans filtre sur l’identifiant ne touche que la ligne du titulaire', async () => {
    const before = await profileOf(bob.id);

    await alice.client.from('profiles').update({ full_name: 'Alice Diop' }).neq('id', alice.id);
    await alice.client.from('profiles').update({ full_name: 'Alice Diop' }).like('email', '%exemple.test');

    expect(await profileOf(bob.id)).toEqual(before);
  });

  it.each([
    ['suspendre son propre compte', { is_active: false }],
    ['changer son adresse e-mail', { email: 'autre@exemple.test' }],
    ['changer l’identifiant du profil', { id: randomUUID() }],
  ])('%s : refusé par la base', async (_label, change) => {
    const before = await profileOf(alice.id);

    const { error } = await alice.client.from('profiles').update(change).eq('id', alice.id);

    expect(error).not.toBeNull();
    expect(await profileOf(alice.id)).toEqual(before);
  });

  it.each([
    ['téléphone sans indicatif', { phone: '771234567' }],
    ['langue inconnue', { preferred_locale: 'xx' }],
    ['nom vide', { full_name: '' }],
    ['nom de 121 caractères', { full_name: 'a'.repeat(121) }],
  ])('%s : refusé par les contraintes de la base (dernière ligne de défense)', async (_label, change) => {
    const before = await profileOf(alice.id);

    const { error } = await alice.client.from('profiles').update(change).eq('id', alice.id);

    expect(error?.code).toBe('23514');
    expect(await profileOf(alice.id)).toEqual(before);
  });

  it('un visiteur sans session ne modifie aucun profil', async () => {
    const before = await profileOf(alice.id);
    const visitor = createClient(local.url, local.anonKey, noSession);

    await visitor.from('profiles').update({ full_name: 'Piraté' }).eq('id', alice.id);

    expect(await profileOf(alice.id)).toEqual(before);
  });
});
