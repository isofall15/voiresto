import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';

// Référencement (prompt 24), vrai serveur de production et vraie base : adresse canonique, liens entre langues réciproques,
// aperçu de partage, un seul titre de niveau 1, images décrites ; pages privées et d'authentification « noindex » ; données
// structurées du restaurant ; image d'aperçu ; plan de site et consignes aux robots ; aucune violation de la politique de
// sécurité des contenus. L'absence d'un restaurant inéligible du plan de site est vérifiée dans la base
// (supabase/tests/database/39-seo-sitemap.test.sql) : le plan de site servi est gardé une heure.

const admin = adminClient();
const runId = Date.now().toString(36);
const LANGUAGES = ['fr', 'en', 'es', 'pt', 'ar'];

// Un point par groupe (playwright.config.ts : ces parcours tournent après la recherche, qu'ils fausseraient sinon).
const ORIGINS: Record<string, { latitude: number; longitude: number }> = {
  'seo-mobile': { latitude: -46, longitude: 60 },
  'seo-desktop': { latitude: -48, longitude: 62 },
};

type Seed = { owner: TestAccount; slug: string; name: string; plainSlug: string; expiredSlug: string; latitude: number; longitude: number };

let seed: Seed;
const created: string[] = [];

async function makeRestaurant(ownerId: string, slug: string, name: string, latitude: number, longitude: number, expiresInDays: number) {
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  const chain = await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']);
  const idOf = (code: string) => (chain.data ?? []).find((row) => row.code === code)?.id as string;
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: ownerId,
      slug,
      name,
      description: 'Cuisine maison',
      country_id: country.data?.id,
      region_id: idOf('SN01'),
      department_id: idOf('SN0101'),
      arrondissement_id: idOf('SN010101'),
      neighborhood: 'Plateau',
      phone_country_code: '221',
      phone_number: '771234567',
      latitude,
      longitude,
      timezone: 'Africa/Dakar',
    })
    .select('id')
    .single();
  expect(inserted.error, `création de ${slug}`).toBeNull();
  const id = inserted.data?.id as string;
  created.push(id);
  const subscription = await admin
    .from('subscriptions')
    .update({
      status: 'active',
      amount_minor: 3000,
      currency_code: 'XOF',
      started_at: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      expires_at: new Date(Date.now() + expiresInDays * 86_400_000).toISOString(),
    })
    .eq('restaurant_id', id);
  expect(subscription.error).toBeNull();
  expect((await admin.from('restaurants').update({ status: 'active' }).eq('id', id)).error).toBeNull();
  return id;
}

async function addPhoto(restaurantId: string) {
  const main = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#2a7f5e' } }).webp().toBuffer();
  const path = `${restaurantId}/${randomUUID()}.webp`;
  expect((await admin.storage.from('restaurant-photos').upload(path, main, { contentType: 'image/webp' })).error).toBeNull();
  const row = await admin.from('restaurant_photos').insert({
    restaurant_id: restaurantId,
    storage_path: path,
    position: 0,
    is_primary: true,
    alt_text: 'Photo',
    content_type: 'image/webp',
    width: 1200,
    height: 900,
    byte_size: main.length,
  });
  expect(row.error).toBeNull();
}

test.beforeAll(async ({}, info) => {
  const { latitude, longitude } = ORIGINS[info.project.name] ?? ORIGINS['seo-mobile']!;
  const marker = `${info.project.name}-${runId}-${info.workerIndex}`;
  const owner = await createAccount(`seo-${info.project.name}`);
  const name = `Chez Awa & Fils ${marker}`;
  const slug = `seo-${marker}`;
  const id = await makeRestaurant(owner.id, slug, name, latitude, longitude, 30);
  const category = await admin.from('menu_categories').select('id').eq('restaurant_id', id).eq('kind', 'lunch').single();
  const service = await admin
    .from('menu_categories')
    .update({ start_time: '11:00', end_time: '15:00', is_active: true })
    .eq('id', category.data?.id as string);
  expect(service.error).toBeNull();
  await addPhoto(id);

  const plainSlug = `seo-sans-photo-${marker}`;
  await makeRestaurant(owner.id, plainSlug, `Sans photo ${marker}`, latitude, longitude + 0.01, 30);
  const expiredSlug = `seo-expire-${marker}`;
  await makeRestaurant(owner.id, expiredSlug, `Expiré ${marker}`, latitude, longitude + 0.02, -1);

  seed = { owner, slug, name, plainSlug, expiredSlug, latitude, longitude };
});

test.afterAll(async () => {
  for (const id of created.splice(0)) {
    const list = await admin.storage.from('restaurant-photos').list(id, { limit: 100 });
    const paths = (list.data ?? []).map((item) => `${id}/${item.name}`);
    if (paths.length > 0) await admin.storage.from('restaurant-photos').remove(paths);
    // Les dépendances d'abord, et un échec se voit : un restaurant d'essai resté public fausserait la recherche des autres parcours.
    for (const table of ['restaurant_photos', 'restaurant_menus', 'subscriptions']) {
      expect((await admin.from(table).delete().eq('restaurant_id', id)).error, table).toBeNull();
    }
    expect((await admin.from('restaurants').delete().eq('id', id)).error).toBeNull();
  }
  await deleteCreatedAccounts();
});

const meta = (page: Page, selector: string) => page.locator(`head ${selector}`).first().getAttribute('content');
const canonicalOf = (page: Page) => page.locator('head link[rel="canonical"]').getAttribute('href');

async function alternatesOf(page: Page): Promise<Record<string, string>> {
  const links = await page
    .locator('head link[rel="alternate"][hreflang]')
    .evaluateAll((nodes) => nodes.map((node) => [node.getAttribute('hreflang'), node.getAttribute('href')]));
  return Object.fromEntries(links) as Record<string, string>;
}

/** Chemin (et paramètres) d'une adresse absolue : le serveur de test n'écoute pas à l'adresse officielle. */
const localPath = (url: string) => `${new URL(url).pathname}${new URL(url).search}`;

test('pages publiques : indexables, canoniques, traduites, avec un seul titre de niveau 1 et des images décrites', async ({ page }) => {
  const restaurant = `/restaurants/${seed.slug}`;
  const titles: string[] = [];

  for (const path of ['', '/search', restaurant, `${restaurant}/menus`]) {
    await page.goto(`/fr${path}`);
    expect(await meta(page, 'meta[name="robots"]'), path).toBe('index, follow');

    const canonical = (await canonicalOf(page)) as string;
    expect(new URL(canonical).pathname).toBe(`/fr${path}`);
    const origin = new URL(canonical).origin;

    const alternates = await alternatesOf(page);
    expect(Object.keys(alternates).sort()).toEqual([...LANGUAGES, 'x-default'].sort());
    for (const language of LANGUAGES) expect(alternates[language]).toBe(`${origin}/${language}${path}`);
    expect(alternates['x-default']).toBe(canonical);

    const title = await page.title();
    titles.push(title);
    expect(await meta(page, 'meta[property="og:title"]')).toBe(title);
    expect(await meta(page, 'meta[property="og:url"]')).toBe(canonical);
    expect(await meta(page, 'meta[property="og:locale"]')).toBe('fr_FR');
    expect(await meta(page, 'meta[name="twitter:card"]')).toBe('summary_large_image');
    expect(await meta(page, 'meta[property="og:image"]')).toContain(origin);
    expect(await meta(page, 'meta[property="og:image:alt"]')).toBeTruthy();
    expect(await meta(page, 'meta[property="og:image:width"]')).toBe('1200');
    expect(await meta(page, 'meta[property="og:image:height"]')).toBe('630');

    await expect(page.locator('h1'), `un seul h1 sur ${path || 'l’accueil'}`).toHaveCount(1);
    const unlabelled = await page
      .locator('img')
      .evaluateAll((images) =>
        images
          .filter((image) => !image.hasAttribute('alt') || !(image.hasAttribute('width') || image.getAttribute('data-nimg') === 'fill'))
          .map((image) => image.outerHTML.slice(0, 120)),
      );
    expect(unlabelled, path).toEqual([]);
  }

  expect(new Set(titles).size).toBe(titles.length);
});

test('liens entre langues réciproques : la version arabe annonce la française, et inversement', async ({ page }) => {
  const path = `/restaurants/${seed.slug}`;
  await page.goto(`/fr${path}`);
  const french = { canonical: await canonicalOf(page), alternates: await alternatesOf(page) };

  await page.goto(`/ar${path}`);
  expect(await canonicalOf(page)).toBe(french.alternates.ar);
  expect(await alternatesOf(page)).toEqual(french.alternates);
  expect((await alternatesOf(page)).fr).toBe(french.canonical);
  expect(await meta(page, 'meta[property="og:locale"]')).toBe('ar_AR');
});

test('données structurées du restaurant, sans violation de la politique de sécurité des contenus', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/content security policy/i.test(message.text())) violations.push(message.text());
  });

  const response = await page.goto(`/fr/restaurants/${seed.slug}`);
  const block = page.locator('script[type="application/ld+json"]');
  await expect(block).toHaveCount(1);
  const data = JSON.parse((await block.textContent()) as string) as Record<string, unknown>;

  expect(data).toMatchObject({
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: seed.name,
    telephone: '+221771234567',
    address: { '@type': 'PostalAddress', streetAddress: 'Plateau', addressCountry: 'SN' },
    geo: { '@type': 'GeoCoordinates', latitude: seed.latitude, longitude: seed.longitude },
    openingHoursSpecification: [{ opens: '11:00', closes: '15:00' }],
  });
  expect(new URL(data.hasMenu as string).pathname).toBe(`/fr/restaurants/${seed.slug}/menus`);
  expect(data.image).toBe(await meta(page, 'meta[property="og:image"]'));

  // Dans le HTML brut, « & » est écrit en séquence JSON : rien dans un nom ne peut ouvrir ni fermer une balise.
  const html = await (response as NonNullable<typeof response>).text();
  const raw = html.split('<script type="application/ld+json">')[1]!.split('</script>')[0]!;
  expect(raw).toContain('Chez Awa \\u0026 Fils');
  expect(raw).not.toMatch(/[<>&]/);
  expect(violations).toEqual([]);
});

test('image d’aperçu : JPEG de 1 200 × 630 px pour le restaurant, image par défaut sans photo, rien pour un inéligible', async ({
  page,
  request,
}) => {
  await page.goto(`/fr/restaurants/${seed.slug}`);
  const image = (await meta(page, 'meta[property="og:image"]')) as string;
  expect(new URL(image).pathname).toBe(`/fr/restaurants/${seed.slug}/share-image`);

  // Sans suivre de renvoi : un échec de préparation renverrait vers l’image par défaut, qui passerait les contrôles suivants.
  const response = await request.get(localPath(image), { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/jpeg');
  const body = await response.body();
  expect(await sharp(body).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 });
  expect(body.byteLength).toBeLessThanOrEqual(300 * 1024);

  await page.goto(`/fr/restaurants/${seed.plainSlug}`);
  const fallback = (await meta(page, 'meta[property="og:image"]')) as string;
  expect(new URL(fallback).pathname).toBe('/opengraph-image.jpg');
  const standard = await request.get(localPath(fallback));
  expect(standard.status()).toBe(200);
  expect(standard.headers()['content-type']).toBe('image/jpeg');

  const hidden = await request.get(`/fr/restaurants/${seed.expiredSlug}/share-image`);
  expect(hidden.status()).toBe(404);
  expect((await hidden.body()).byteLength).toBe(0);
});

test('pages d’authentification et espaces privés : « noindex », sans adresse canonique', async ({ page }) => {
  for (const path of ['/fr/login', '/fr/signup', '/fr/forgot-password', '/en/verify-email', '/ar/login']) {
    await page.goto(path);
    expect(await meta(page, 'meta[name="robots"]'), path).toBe('noindex, nofollow');
    await expect(page.locator('head link[rel="canonical"]')).toHaveCount(0);
  }

  await logIn(page, seed.owner);
  for (const path of ['/fr/dashboard', '/fr/dashboard/profile']) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    expect(await meta(page, 'meta[name="robots"]'), path).toBe('noindex, nofollow');
    await expect(page.locator('head link[rel="canonical"]')).toHaveCount(0);
  }
});

test('plan de site et consignes aux robots : pages publiques seulement', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  const rules = await robots.text();
  expect(rules).toContain('Allow: /');
  for (const blocked of ['/api/', '/fr/dashboard', '/en/admin', '/es/login', '/pt/signup', '/ar/reset-password']) {
    expect(rules).toContain(`Disallow: ${blocked}`);
  }
  expect(rules).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\/0\.xml/);

  const sitemap = await request.get('/sitemap/0.xml');
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()['content-type']).toContain('xml');
  const xml = await sitemap.text();
  expect(xml).toMatch(/<loc>https?:\/\/[^<]+\/fr<\/loc>/);
  expect(xml).toMatch(/<loc>https?:\/\/[^<]+\/ar\/search<\/loc>/);
  for (const language of [...LANGUAGES, 'x-default']) expect(xml).toContain(`hreflang="${language}"`);
  expect(xml).not.toMatch(/\/(dashboard|admin|login|signup|verify-email|forgot-password|reset-password|api)\b/);
  expect(xml).not.toContain(seed.expiredSlug);

  // Un fichier qui n'existe pas (au-delà du dernier) est introuvable.
  expect((await request.get('/sitemap/9.xml')).status()).toBe(404);
});
