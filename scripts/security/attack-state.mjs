/**
 * État des cibles d'une campagne d'attaque (prompt 29), en LECTURE seule, sur la pile locale : permet à un agent de savoir
 * si son attaque a réellement modifié des données. N'affiche que des données inventées, jamais de secret.
 */
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { localEnv } from './attack-common.mjs';

export async function printState(idsFile) {
  const ids = JSON.parse(readFileSync(idsFile, 'utf8'));
  const env = localEnv();
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const read = async (table, columns, column, values) => (await admin.from(table).select(columns).in(column, values)).data ?? [];
  const owners = [ids.victim, ids.attacker, ids.authVictim];
  const restaurants = await read('restaurants', '*', 'owner_id', [ids.victim]);
  const restaurantIds = restaurants.map((row) => row.id);
  const state = {
    profiles: await read('profiles', 'id, full_name, phone, preferred_locale, is_active', 'id', owners),
    roles: await read('user_roles', 'user_id, role', 'user_id', owners),
    victimRestaurants: restaurants,
    victimSubscriptions: await read('subscriptions', '*', 'restaurant_id', restaurantIds),
    victimPayments: await read('payments', 'internal_reference, status, amount_minor, currency_code', 'restaurant_id', restaurantIds),
    victimMenus: await read('restaurant_menus', 'id, name, restaurant_id', 'restaurant_id', restaurantIds),
    victimPhotos: await read('restaurant_photos', 'id, storage_path, is_primary, alt_text', 'restaurant_id', restaurantIds),
    attackerRestaurants: await read('restaurants', 'id, name, status, is_publicly_visible', 'owner_id', [ids.attacker]),
  };
  console.log(JSON.stringify(state, null, 1));
}
