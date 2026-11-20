import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localSupabase, type LocalSupabase } from './helpers';

// Limite de 15 menus par catégorie sous CHARGE CONCURRENTE (docs/database.md). Le test pgTAP vérifie la seizième
// insertion dans une seule session ; celui-ci lance des insertions simultanées par l'API : chaque requête utilise
// sa propre connexion à la base. Sans le verrou de la ligne de la catégorie (FOR UPDATE), deux requêtes
// simultanées compteraient chacune 14 menus et insèreraient toutes les deux : la limite serait dépassée.
//
// Les données d'essai sont créées avec la clé secrète (le client n'a aucun droit d'écriture) et supprimées à la fin.
let local: LocalSupabase;
let admin: SupabaseClient;
let userId: string | undefined;
let restaurantId: string | undefined;

const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;

// Erreurs d'INFRASTRUCTURE passagères (délai de la base dépassé, connexion coupée) : sur un poste chargé, quelques
// requêtes d'un lot de 40 simultanées peuvent échouer AVANT d'atteindre la règle métier. Elles sont rejouées ; une
// réponse « Limite atteinte » ne l'est jamais. La propriété vérifiée ne change pas : jamais plus de 15 menus par
// catégorie, et exactement 15 acceptés quand plus de 15 sont tentés.
function isInfrastructureError(error: { message?: string; code?: string } | null): boolean {
  if (!error || error.message?.includes('Limite atteinte')) return false;
  return error.code === '57014' || /fetch failed|timeout|ECONN/i.test(error.message ?? '');
}

async function insertMenu(row: { restaurant_id: string; category_id: string; name: string }) {
  let result = await admin.from('restaurant_menus').insert(row);
  for (let attempt = 0; attempt < 3 && isInfrastructureError(result.error); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    result = await admin.from('restaurant_menus').insert(row);
  }
  return result;
}

beforeAll(async () => {
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);

  const email = `concurrence-${randomUUID()}@exemple.test`;
  // La gâchette d'inscription exige un nom complet dans les métadonnées : elle crée le profil et le rôle « restaurateur ».
  const created = await admin.auth.admin.createUser({
    email,
    password: `Essai-${randomUUID()}`,
    email_confirm: true,
    user_metadata: { full_name: 'Essai Concurrence' },
  });
  userId = created.data.user?.id;
  expect(userId, 'création du compte d’essai').toBeDefined();

  const profile = await admin.from('profiles').select('id').eq('id', userId!).single();
  expect(profile.error, 'profil créé par la gâchette').toBeNull();

  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'lecture du Sénégal (données de départ chargées ?)').toBeNull();

  const slug = `concurrence-${randomUUID().slice(0, 8)}`;
  const insertRestaurant = () =>
    admin
      .from('restaurants')
      .insert({
        owner_id: userId!,
        slug,
        name: 'Essai concurrence',
        country_id: country.data!.id,
        neighborhood: 'Plateau',
        phone_country_code: '221',
        phone_number: '771234567',
        latitude: 14.6928,
        longitude: -17.4467,
      })
      .select('id')
      .single();
  let restaurant = await insertRestaurant();
  for (let attempt = 0; attempt < 3 && isInfrastructureError(restaurant.error); attempt++) {
    // Réponse perdue : le restaurant a pu être créé malgré tout (le « slug » est unique) ; sinon on rejoue.
    const existing = await admin.from('restaurants').select('id').eq('slug', slug).single();
    restaurant = existing.error ? await insertRestaurant() : existing;
  }
  expect(restaurant.error, 'création du restaurant').toBeNull();
  restaurantId = restaurant.data!.id;
}, 60_000);

afterAll(async () => {
  // Nettoyage dans l'ordre des dépendances : l'abonnement (RESTRICT), le restaurant (catégories et menus en
  // cascade), le profil, puis le compte.
  if (restaurantId) {
    await admin.from('subscriptions').delete().eq('restaurant_id', restaurantId);
    await admin.from('restaurants').delete().eq('id', restaurantId);
  }
  if (userId) {
    await admin.from('profiles').delete().eq('id', userId);
    await admin.auth.admin.deleteUser(userId);
  }
}, 60_000);

describe('limite de 15 menus par catégorie, insertions simultanées', () => {
  it('accepte exactement 15 menus parmi 20 insertions lancées en même temps', async () => {
    const category = await admin
      .from('menu_categories')
      .select('id')
      .eq('restaurant_id', restaurantId!)
      .eq('kind', 'lunch')
      .single();
    expect(category.error).toBeNull();

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        insertMenu({
          restaurant_id: restaurantId!,
          category_id: category.data!.id,
          name: `Menu simultané ${index + 1}`,
        }),
      ),
    );

    const accepted = results.filter((result) => result.error === null).length;
    const refused = results.filter((result) => result.error !== null);

    expect(accepted).toBe(15);
    expect(refused).toHaveLength(5);
    for (const result of refused) expect(result.error?.message).toContain('Limite atteinte');

    // L'état final de la base fait foi : jamais plus de 15 menus dans la catégorie.
    const count = await admin
      .from('restaurant_menus')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', category.data!.id);
    expect(count.count).toBe(15);
  }, 60_000);

  it('garde la limite quand des insertions simultanées visent des catégories différentes', async () => {
    const categories = await admin
      .from('menu_categories')
      .select('id, kind')
      .eq('restaurant_id', restaurantId!)
      .in('kind', ['breakfast', 'dinner']);
    expect(categories.error).toBeNull();
    expect(categories.data).toHaveLength(2);

    // 20 insertions par catégorie, toutes en même temps : chaque catégorie accepte 15 menus, pas un de plus.
    const results = await Promise.all(
      categories.data!.flatMap((category) =>
        Array.from({ length: 20 }, (_, index) =>
          insertMenu({
            restaurant_id: restaurantId!,
            category_id: category.id,
            name: `${category.kind} ${index + 1}`,
          }),
        ),
      ),
    );
    expect(results.filter((result) => result.error === null)).toHaveLength(30);

    const total = await admin
      .from('restaurant_menus')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId!);
    // 15 (déjeuner) + 15 + 15 : 45 menus au total, jamais plus de 15 par catégorie.
    expect(total.count).toBe(45);
  }, 60_000);
});
