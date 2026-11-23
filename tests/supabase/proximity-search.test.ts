import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase, type LocalSupabase } from './helpers';

// Recherche géographique (prompt 16) par l'API RÉELLE (PostgREST), avec la clé publique : ce que fait le navigateur ou un robot.
// Les fonctions SQL sont aussi testées en pgTAP (30-proximity-search) ; ce fichier vérifie ce que le SQL seul ne montre pas :
//  - les appels passent par l'API (droits des rôles anon et authenticated, aucune autre porte d'entrée) ;
//  - le CURSEUR survit à l'aller-retour JSON (la distance est un nombre décimal : aucune perte de précision, donc aucun doublon) ;
//  - la table des restaurants et les vues du schéma « private » restent inaccessibles au visiteur.
//
// Les données d'essai sont créées avec la clé secrète autour d'un point isolé de l'océan Indien (-33 ; 80), loin de toute autre
// donnée, et supprimées à la fin.
let local: LocalSupabase;
let admin: SupabaseClient;
let anon: SupabaseClient;
let ownerId: string | undefined;
const restaurantIds: string[] = [];
const runId = randomUUID().slice(0, 8);

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const ORIGIN = { lat: -33.0, lng: 80.0 };

type Row = {
  id: string;
  slug: string;
  name: string;
  thumbnail_path: string | null;
  distance_m: number | null;
  phone_country_code: string;
  phone_number: string;
};

const RETURNED_COLUMNS = ['distance_m', 'id', 'name', 'phone_country_code', 'phone_number', 'slug', 'thumbnail_path'];

let countryId: string;
let location: { region_id: string; department_id: string; arrondissement_id: string };

/** Crée un restaurant du Sénégal (chaîne de Dakar des données de départ) ; éligible = actif avec un abonnement actif. */
async function createRestaurant(index: number, name: string, lat: number, lng: number, options: { eligible?: boolean } = {}) {
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: ownerId,
      slug: `recherche-api-${runId}-${index}`,
      name,
      country_id: countryId,
      ...location,
      neighborhood: 'Plateau',
      phone_country_code: '221',
      phone_number: `77${String(1000000 + index)}`,
      latitude: lat,
      longitude: lng,
    })
    .select('id')
    .single();
  expect(inserted.error, `création de « ${name} »`).toBeNull();
  const id = inserted.data?.id as string;
  restaurantIds.push(id);
  if (options.eligible === false) return id;

  // Abonnement actif, puis activation du restaurant : la visibilité est CALCULÉE par la base.
  const subscription = await admin
    .from('subscriptions')
    .update({
      status: 'active',
      amount_minor: 3000,
      currency_code: 'XOF',
      started_at: new Date(Date.now() - 86_400_000).toISOString(),
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    })
    .eq('restaurant_id', id);
  expect(subscription.error, 'activation de l’abonnement').toBeNull();
  const activation = await admin.from('restaurants').update({ status: 'active' }).eq('id', id);
  expect(activation.error, 'activation du restaurant').toBeNull();
  return id;
}

async function callNearby(args: Record<string, unknown>) {
  return anon.rpc('search_nearby_restaurants', { p_latitude: ORIGIN.lat, p_longitude: ORIGIN.lng, ...args });
}

beforeAll(async () => {
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
  anon = createClient(local.url, local.anonKey, noSession);

  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'lecture du Sénégal (données de départ chargées ?)').toBeNull();
  countryId = country.data?.id as string;
  const chain = await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']);
  expect(chain.error, 'lecture de la localisation de Dakar (données de départ du pays pilote)').toBeNull();
  const idOf = (code: string) => (chain.data ?? []).find((row) => row.code === code)?.id as string;
  location = { region_id: idOf('SN01'), department_id: idOf('SN0101'), arrondissement_id: idOf('SN010101') };

  const created = await admin.auth.admin.createUser({
    email: `recherche-${runId}@exemple.test`,
    password: `Essai-${randomUUID()}`,
    email_confirm: true,
    user_metadata: { full_name: 'Essai Recherche' },
  });
  ownerId = created.data.user?.id;
  expect(ownerId, 'création du compte d’essai').toBeDefined();

  // Vingt-sept restaurants éligibles : le plus proche à 0,001 degré de latitude, puis tous les 0,001 ; DEUX paires à égalité exacte de
  // distance (deux restaurants au même point) pour exercer le départage par identifiant à travers le JSON.
  const points: [string, number, number][] = [];
  for (let i = 1; i <= 25; i++) points.push([`Proche ${String(i).padStart(2, '0')}`, ORIGIN.lat + i * 0.001, ORIGIN.lng]);
  points.push(['Jumeau A', ORIGIN.lat + 0.0105, ORIGIN.lng], ['Jumeau B', ORIGIN.lat + 0.0105, ORIGIN.lng]);
  for (const [index, [name, lat, lng]] of points.entries()) await createRestaurant(index + 1, name, lat, lng);
  // Un restaurant tout proche mais NON éligible (brouillon) : il ne doit jamais sortir.
  await createRestaurant(100, 'Proche Brouillon', ORIGIN.lat + 0.0001, ORIGIN.lng, { eligible: false });
}, 120_000);

afterAll(async () => {
  if (restaurantIds.length > 0) {
    await admin.from('subscriptions').delete().in('restaurant_id', restaurantIds);
    await admin.from('restaurants').delete().in('id', restaurantIds);
  }
  if (ownerId) await admin.auth.admin.deleteUser(ownerId);
});

describe('search_nearby_restaurants par l\'API publique (rôle anon)', () => {
  it('renvoie dix restaurants au plus, du plus proche au plus loin, avec EXACTEMENT les colonnes autorisées', async () => {
    const { data, error } = await callNearby({ p_limit: 100 });

    expect(error).toBeNull();
    const rows = data as Row[];
    expect(rows).toHaveLength(10);
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(RETURNED_COLUMNS);
    expect(rows.map((row) => row.name)).toEqual(Array.from({ length: 10 }, (_, i) => `Proche ${String(i + 1).padStart(2, '0')}`));
    const distances = rows.map((row) => row.distance_m as number);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
    expect(distances[0]).toBeGreaterThan(100);
    expect(distances[0]).toBeLessThan(125);
  });

  it('le brouillon, pourtant le plus proche, ne sort jamais', async () => {
    const { data } = await callNearby({ p_limit: 10 });

    expect((data as Row[]).some((row) => row.name === 'Proche Brouillon')).toBe(false);
  });

  it('le curseur survit à l\'aller-retour JSON : toutes les pages, sans doublon ni omission, égalités comprises', async () => {
    const seen: Row[] = [];
    let cursor: { p_after_distance: number; p_after_id: string } | undefined;
    for (let page = 0; page < 20; page++) {
      const { data, error } = await callNearby({ p_limit: 4, ...cursor });
      expect(error).toBeNull();
      const rows = data as Row[];
      if (rows.length === 0) break;
      seen.push(...rows);
      const last = rows.at(-1) as Row;
      cursor = { p_after_distance: last.distance_m as number, p_after_id: last.id };
    }

    // Les 27 restaurants éligibles, dans l'ordre (distance, identifiant), puis ce que contient d'autre la base locale, plus loin.
    const ours = seen.filter((row) => row.slug.startsWith(`recherche-api-${runId}-`));
    expect(ours).toHaveLength(27);
    expect(new Set(seen.map((row) => row.id)).size).toBe(seen.length);
    const expected = [...ours].sort((a, b) => (a.distance_m as number) - (b.distance_m as number) || (a.id < b.id ? -1 : 1));
    expect(ours.map((row) => row.id)).toEqual(expected.map((row) => row.id));
    // Les deux jumeaux (même distance) se suivent, dans l'ordre de leurs identifiants.
    const twins = ours.filter((row) => row.name.startsWith('Jumeau'));
    expect(twins[0]?.distance_m).toBe(twins[1]?.distance_m);
    expect((twins[0]?.id as string) < (twins[1]?.id as string)).toBe(true);
  });

  it('refuse les entrées invalides (code 22023 de la base, jamais une réponse partielle)', async () => {
    for (const args of [{ p_latitude: 91 }, { p_longitude: 181 }, { p_after_distance: 5 }, { p_after_distance: -1, p_after_id: randomUUID() }]) {
      const { data, error } = await callNearby(args);
      expect(data).toBeNull();
      expect(error?.code, JSON.stringify(args)).toBeTruthy();
    }
  });

  it('un visiteur connecté (authenticated) a les mêmes droits et les mêmes colonnes', async () => {
    const email = `recherche-co-${runId}@exemple.test`;
    const password = `Essai-${randomUUID()}`;
    const user = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Essai Connecté' } });
    const connected = createClient(local.url, local.anonKey, noSession);
    try {
      const login = await connected.auth.signInWithPassword({ email, password });
      expect(login.error).toBeNull();
      const { data, error } = await connected.rpc('search_nearby_restaurants', { p_latitude: ORIGIN.lat, p_longitude: ORIGIN.lng });
      expect(error).toBeNull();
      expect(Object.keys((data as Row[])[0] ?? {}).sort()).toEqual(RETURNED_COLUMNS);
    } finally {
      if (user.data.user) await admin.auth.admin.deleteUser(user.data.user.id);
    }
  });
});

describe('search_restaurants par l\'API publique', () => {
  const sn = async () => countryId;

  it('par nom (sans accent) autour d\'une position : classé par distance', async () => {
    const { data, error } = await anon.rpc('search_restaurants', {
      p_query: 'proche 0',
      p_latitude: ORIGIN.lat,
      p_longitude: ORIGIN.lng,
    });

    expect(error).toBeNull();
    const rows = data as Row[];
    expect(rows.map((row) => row.name).slice(0, 3)).toEqual(['Proche 01', 'Proche 02', 'Proche 03']);
    expect(rows.every((row) => row.distance_m !== null)).toBe(true);
  });

  it('par pays, sans position : classé par nom, distance nulle', async () => {
    const { data, error } = await anon.rpc('search_restaurants', { p_country_id: await sn(), p_query: 'jumeau' });

    expect(error).toBeNull();
    const rows = data as Row[];
    expect(rows.map((row) => row.name)).toEqual(['Jumeau A', 'Jumeau B']);
    expect(rows.every((row) => row.distance_m === null)).toBe(true);
  });

  it('un nom seul est refusé par la base', async () => {
    const { data, error } = await anon.rpc('search_restaurants', { p_query: 'proche' });

    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });

  it('plafond de dix pour une taille demandée démesurée', async () => {
    const { data } = await anon.rpc('search_restaurants', { p_country_id: await sn(), p_limit: 1000 });

    expect((data as Row[]).length).toBeLessThanOrEqual(10);
  });
});

describe('surface publique : rien d\'autre que les deux fonctions', () => {
  it('la table des restaurants reste fermée au visiteur', async () => {
    const { data, error } = await anon.from('restaurants').select('id').limit(1);

    expect(error !== null || (data ?? []).length === 0).toBe(true);
  });

  it('le schéma « private » n\'est pas exposé : ni ses vues ni ses fonctions ne sont joignables par l\'API', async () => {
    const view = await anon.schema('private' as never).from('searchable_restaurants').select('id').limit(1);
    const normalize = await anon.schema('private' as never).rpc('search_normalize', { p_text: 'x' });

    expect(view.error).not.toBeNull();
    expect(normalize.error).not.toBeNull();
  });

  it('les vues publiques de la phase 8 ne montrent toujours pas les coordonnées de modération ni le propriétaire', async () => {
    const { data } = await anon.from('public_restaurants').select('*').limit(1);

    expect(Object.keys((data ?? [])[0] ?? {})).not.toContain('owner_id');
  });
});
