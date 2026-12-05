import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { createAccount, deleteCreatedAccounts } from '../e2e/helpers/accounts';
import { expect } from '../e2e/helpers/fixtures';
import { adminClient } from '../e2e/helpers/local-stack';

// Données d'essai communes aux mesures (pages.spec.ts et lighthouse.spec.ts) : une fiche complète (plats et photos) et neuf
// voisins, pour une première page de recherche pleine. Pile locale seulement ; tout est supprimé à la fin.

const admin = adminClient();
const created: string[] = [];

/** Point isolé (aucun autre restaurant d'essai) autour duquel les restaurants sont publiés. */
export const origin = { latitude: -45.0, longitude: 75.0 };

async function makeRestaurant(ownerId: string, slug: string, name: string, longitudeShift: number): Promise<string> {
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error).toBeNull();
  const chain = await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']);
  expect(chain.error).toBeNull();
  const idOf = (code: string) => (chain.data ?? []).find((row) => row.code === code)?.id as string;
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: ownerId,
      slug,
      name,
      description: 'Cuisine sénégalaise maison : thiéboudienne, yassa et mafé, servis midi et soir.',
      country_id: country.data?.id,
      region_id: idOf('SN01'),
      department_id: idOf('SN0101'),
      arrondissement_id: idOf('SN010101'),
      neighborhood: 'Plateau',
      phone_country_code: '221',
      phone_number: '771234567',
      latitude: origin.latitude,
      longitude: origin.longitude + longitudeShift,
      timezone: 'Africa/Dakar',
    })
    .select('id')
    .single();
  expect(inserted.error).toBeNull();
  const id = inserted.data?.id as string;
  created.push(id);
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
  expect(subscription.error).toBeNull();
  expect((await admin.from('restaurants').update({ status: 'active' }).eq('id', id)).error).toBeNull();
  return id;
}

async function uploadPhoto(restaurantId: string, position: number) {
  const main = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#2a7f5e' } }).webp().toBuffer();
  const thumbnail = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#d8bf7a' } }).webp().toBuffer();
  const mainPath = `${restaurantId}/${randomUUID()}.webp`;
  const thumbnailPath = `${restaurantId}/${randomUUID()}.webp`;
  for (const [path, buffer] of [
    [mainPath, main],
    [thumbnailPath, thumbnail],
  ] as const) {
    expect((await admin.storage.from('restaurant-photos').upload(path, buffer, { contentType: 'image/webp' })).error).toBeNull();
  }
  const row = await admin.from('restaurant_photos').insert({
    restaurant_id: restaurantId,
    storage_path: mainPath,
    thumbnail_path: thumbnailPath,
    position,
    is_primary: position === 0,
    alt_text: 'Photo',
    content_type: 'image/webp',
    width: 1200,
    height: 900,
    byte_size: main.length,
  });
  expect(row.error).toBeNull();
}

export async function createPerfRestaurants(mainSlug: string, runId: string): Promise<void> {
  const owner = await createAccount('perf');
  const id = await makeRestaurant(owner.id, mainSlug, `Chez Awa ${runId}`, 0);
  const categories = await admin.from('menu_categories').select('id, kind').eq('restaurant_id', id);
  const lunch = categories.data?.find((row) => row.kind === 'lunch')?.id as string;
  expect((await admin.from('menu_categories').update({ start_time: '11:00', end_time: '15:00', is_active: true }).eq('id', lunch)).error).toBeNull();
  for (let n = 1; n <= 6; n++) {
    expect((await admin.from('restaurant_menus').insert({ restaurant_id: id, category_id: lunch, name: `Plat ${n}`, position: n })).error).toBeNull();
  }
  for (let position = 0; position < 3; position++) await uploadPhoto(id, position);
  // Neuf voisins : une première page de recherche complète (dix résultats avec leur vignette).
  for (let n = 1; n <= 9; n++) {
    const neighbour = await makeRestaurant(owner.id, `perf-voisin-${n}-${runId}`, `Restaurant voisin ${n} ${runId}`, n * 0.001);
    await uploadPhoto(neighbour, 0);
  }
}

export async function removePerfRestaurants(): Promise<void> {
  const ids = created.splice(0);
  for (const id of ids) {
    const list = await admin.storage.from('restaurant-photos').list(id, { limit: 100 });
    const paths = (list.data ?? []).map((item) => `${id}/${item.name}`);
    if (paths.length > 0) await admin.storage.from('restaurant-photos').remove(paths);
  }
  if (ids.length > 0) {
    // L'abonnement retient le restaurant (clé étrangère) : il part en premier, sinon les données d'essai restent.
    expect((await admin.from('subscriptions').delete().in('restaurant_id', ids)).error).toBeNull();
    expect((await admin.from('restaurants').delete().in('id', ids)).error).toBeNull();
  }
  await deleteCreatedAccounts();
}
