import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { Browser, BrowserContext, Page } from '@playwright/test';
import sharp from 'sharp';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';

// Pages publiques (prompt 17), de bout en bout : vrai navigateur sur un écran de 360 px, vrai serveur de production, vraie base, vrai
// stockage. Accueil, recherche, fiche d'un restaurant, menus ; boutons WhatsApp et appel ; indicateur « ouvert maintenant » à des
// heures fixées ; restaurants expiré, suspendu, inconnu ou archivé : 404 ; une modification de menu et un archivage apparaissent
// publiquement dès la visite suivante (invalidation par étiquette) ; aucun champ privé dans le HTML ni dans les données de la page ;
// accessibilité (axe) ; aucune page publique rendue dynamiquement par erreur (en-têtes de cache).
//
// Les restaurants d'essai sont créés avec la clé de service autour d'un point isolé (propre à chaque projet : mobile et ordinateur
// tournent en parallèle) et supprimés à la fin, comptes d'essai compris.

const admin = adminClient();
const runId = Date.now().toString(36);

type Origin = { latitude: number; longitude: number; marker: string };
const ORIGINS: Record<string, Origin> = {
  mobile: { latitude: -40.0, longitude: 70.0, marker: 'mobile' },
  desktop: { latitude: -42.0, longitude: 72.0, marker: 'desktop' },
};

type Seed = {
  owner: TestAccount;
  marker: string;
  origin: Origin;
  /** Restaurant public principal. */
  main: { id: string; slug: string; name: string; menuIds: string[] };
  expired: { slug: string };
  suspended: { slug: string };
  unknownSlug: string;
};

let seed: Seed;
const created: string[] = [];

async function makeRestaurant(
  ownerId: string,
  options: { slug: string; name: string; description?: string; latitude: number; longitude: number },
): Promise<string> {
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error).toBeNull();
  const chain = await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']);
  expect(chain.error).toBeNull();
  const idOf = (code: string) => (chain.data ?? []).find((row) => row.code === code)?.id as string;
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: ownerId,
      slug: options.slug,
      name: options.name,
      description: options.description ?? null,
      country_id: country.data?.id,
      region_id: idOf('SN01'),
      department_id: idOf('SN0101'),
      arrondissement_id: idOf('SN010101'),
      neighborhood: 'Plateau',
      phone_country_code: '221',
      phone_number: '771234567',
      latitude: options.latitude,
      longitude: options.longitude,
      timezone: 'Africa/Dakar',
    })
    .select('id')
    .single();
  expect(inserted.error, `création de ${options.slug}`).toBeNull();
  const id = inserted.data?.id as string;
  created.push(id);
  return id;
}

async function activate(id: string, expiresInDays: number) {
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
}

async function uploadPhoto(restaurantId: string, position: number, primary: boolean) {
  const main = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#2a7f5e' } }).webp().toBuffer();
  const thumbnail = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#d8bf7a' } }).webp().toBuffer();
  const mainPath = `${restaurantId}/${randomUUID()}.webp`;
  const thumbnailPath = `${restaurantId}/${randomUUID()}.webp`;
  for (const [path, buffer] of [
    [mainPath, main],
    [thumbnailPath, thumbnail],
  ] as const) {
    const sent = await admin.storage.from('restaurant-photos').upload(path, buffer, { contentType: 'image/webp' });
    expect(sent.error).toBeNull();
  }
  const row = await admin.from('restaurant_photos').insert({
    restaurant_id: restaurantId,
    storage_path: mainPath,
    thumbnail_path: thumbnailPath,
    position,
    is_primary: primary,
    alt_text: 'Photo',
    content_type: 'image/webp',
    width: 1200,
    height: 900,
    byte_size: main.length,
  });
  expect(row.error).toBeNull();
}

async function seedAll(project: string) {
  const origin = ORIGINS[project] ?? ORIGINS.mobile!;
  const marker = `${origin.marker}-${runId}`;
  const owner = await createAccount(`pages-${origin.marker}`);

  const name = `Chez Awa ${origin.marker} ${runId}`;
  const mainSlug = `pages-${marker}`;
  const mainId = await makeRestaurant(owner.id, {
    slug: mainSlug,
    name,
    // La base refuse « < » et « > » dans une description : les attaques testées sont écrites SANS chevrons (entités HTML, adresse
    // « javascript: », syntaxe de lien) et doivent s'afficher comme du texte ordinaire.
    description:
      'Cuisine *sénégalaise* maison\n- thiéboudienne\n- yassa\n&lt;script&gt;window.__injected = 1&lt;/script&gt; javascript:window.__injected=2 [lien](javascript:window.__injected=3)',
    latitude: origin.latitude,
    longitude: origin.longitude,
  });
  await activate(mainId, 30);

  // Horaires : déjeuner 11:00-15:00 et dîner 22:00-02:00 (passe minuit) actifs ; petit déjeuner et goûter non proposés.
  const categories = await admin.from('menu_categories').select('id, kind').eq('restaurant_id', mainId);
  expect(categories.error).toBeNull();
  const category = (kind: string) => categories.data?.find((row) => row.kind === kind)?.id as string;
  for (const [kind, start, end] of [
    ['lunch', '11:00', '15:00'],
    ['dinner', '22:00', '02:00'],
  ] as const) {
    const updated = await admin.from('menu_categories').update({ start_time: start, end_time: end, is_active: true }).eq('id', category(kind));
    expect(updated.error).toBeNull();
  }

  const menuIds: string[] = [];
  for (let n = 1; n <= 6; n++) {
    const inserted = await admin
      .from('restaurant_menus')
      .insert({
        restaurant_id: mainId,
        category_id: category('lunch'),
        name: `Plat ${n} ${origin.marker}`,
        description: n === 1 ? 'Riz, poisson &lt;b&gt;frais&lt;/b&gt; et légumes' : null,
        position: n,
      })
      .select('id')
      .single();
    expect(inserted.error).toBeNull();
    menuIds.push(inserted.data?.id as string);
  }
  const dinner = await admin
    .from('restaurant_menus')
    .insert({ restaurant_id: mainId, category_id: category('dinner'), name: `Dîner ${origin.marker}`, position: 1 })
    .select('id')
    .single();
  expect(dinner.error).toBeNull();
  menuIds.push(dinner.data?.id as string);

  await uploadPhoto(mainId, 0, true);
  await uploadPhoto(mainId, 1, false);
  await uploadPhoto(mainId, 2, false);

  // Un restaurant DONT L'ABONNEMENT A EXPIRÉ (actif en base, échu dans le temps) et un restaurant SUSPENDU.
  const expiredSlug = `pages-expire-${marker}`;
  const expiredId = await makeRestaurant(owner.id, { slug: expiredSlug, name: `Expiré ${marker}`, latitude: origin.latitude, longitude: origin.longitude + 0.01 });
  await activate(expiredId, -1);
  const suspendedSlug = `pages-suspendu-${marker}`;
  const suspendedId = await makeRestaurant(owner.id, { slug: suspendedSlug, name: `Suspendu ${marker}`, latitude: origin.latitude, longitude: origin.longitude + 0.02 });
  await activate(suspendedId, 30);
  expect((await admin.from('restaurants').update({ status: 'suspended' }).eq('id', suspendedId)).error).toBeNull();

  seed = {
    owner,
    marker,
    origin,
    main: { id: mainId, slug: mainSlug, name, menuIds },
    expired: { slug: expiredSlug },
    suspended: { slug: suspendedSlug },
    unknownSlug: `pages-inconnu-${marker}`,
  };
}

async function cleanup() {
  for (const id of created.splice(0)) {
    const list = await admin.storage.from('restaurant-photos').list(id, { limit: 100 });
    const paths = (list.data ?? []).map((item) => `${id}/${item.name}`);
    if (paths.length > 0) await admin.storage.from('restaurant-photos').remove(paths);
    await admin.from('restaurant_photos').delete().eq('restaurant_id', id);
    await admin.from('restaurant_menus').delete().eq('restaurant_id', id);
    await admin.from('subscriptions').delete().eq('restaurant_id', id);
    await admin.from('restaurants').delete().eq('id', id);
  }
  await deleteCreatedAccounts();
}

// Tous les tests d'un projet dans un seul processus, dans l'ordre : les données d'essai sont créées une fois, supprimées une fois.
test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(180_000);
  await seedAll(testInfo.project.name);
});
test.afterAll(async () => {
  await cleanup();
});

// Écran de 360 px sur téléphone (le plus étroit pris en charge) ; l'ordinateur garde sa taille.
test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 360, height: 740 });
});

const articles = (page: Page) => page.getByRole('article');

async function grantPosition(context: BrowserContext, latitude: number, longitude: number) {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude, longitude });
}

/** Aucun défilement horizontal : la page tient dans la largeur de l'écran. */
async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const restaurantPath = (slug: string) => `/fr/restaurants/${slug}`;

test.describe('accueil', () => {
  test('logo, présentation, bouton de position, barre de recherche et accès professionnel, sans débordement', async ({ page }) => {
    const response = await page.goto('/fr');
    expect(response?.status()).toBe(200);

    await expect(page.getByRole('heading', { level: 1, name: 'Voiresto' })).toBeVisible();
    await expect(page.getByRole('banner').getByRole('img', { name: 'Voiresto' })).toBeVisible();
    await expect(page.getByText('Consultez les menus et les horaires')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Autour de moi' })).toBeVisible();
    await expect(page.getByRole('search').getByRole('searchbox', { name: 'Nom du restaurant' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Espace professionnel' }).first()).toBeVisible();
    // Choix de la langue et accès rapide à la recherche (téléphone) dans l'en-tête.
    await expect(page.getByRole('navigation', { name: 'Langue' })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test('« Autour de moi » (position simulée) affiche les restaurants proches, sans demande avant le clic', async ({ page, context }) => {
    await grantPosition(context, seed.origin.latitude, seed.origin.longitude);
    await page.goto('/fr');
    await expect(page.getByRole('button', { name: 'Autour de moi' })).toBeEnabled();
    await expect(articles(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Autour de moi' }).click();
    await expect(articles(page).first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: seed.main.name })).toBeVisible();
    // Le restaurant expiré et le restaurant suspendu n'y figurent jamais.
    await expect(page.getByRole('heading', { level: 3, name: new RegExp(`Expiré|Suspendu`) })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Voir tous les résultats' })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test('la barre de recherche ouvre la recherche avec le nom saisi, cherché autour de la position connue', async ({ page, context }) => {
    await grantPosition(context, seed.origin.latitude, seed.origin.longitude);
    await page.goto('/fr');
    await page.getByRole('button', { name: 'Autour de moi' }).click();
    await expect(articles(page).first()).toBeVisible();

    await page.getByRole('search').getByRole('searchbox', { name: 'Nom du restaurant' }).fill('Chez Awa');
    await page.getByRole('search').getByRole('button', { name: 'Rechercher' }).click();
    await expect(page).toHaveURL(/\/fr\/search\?q=Chez\+Awa$/);
    await expect(page.getByRole('heading', { level: 3, name: seed.main.name })).toBeVisible();
  });

  test('sans position, le nom saisi est repris dans la recherche, qui demande un pays', async ({ page }) => {
    await page.goto('/fr');
    await page.getByRole('search').getByRole('searchbox', { name: 'Nom du restaurant' }).fill('Chez Awa');
    await page.getByRole('search').getByRole('button', { name: 'Rechercher' }).click();
    await expect(page).toHaveURL(/\/fr\/search\?q=Chez\+Awa$/);
    await expect(page.locator('#search-name')).toHaveValue('Chez Awa');
  });
});

test.describe('recherche', () => {
  test('hors connexion : message clair et reprise automatique au retour du réseau', async ({ page, context }) => {
    await grantPosition(context, seed.origin.latitude, seed.origin.longitude);
    await page.goto('/fr/search');
    await expect(page.getByRole('button', { name: 'Autour de moi' })).toBeEnabled();
    await expect(page.getByLabel('Pays', { exact: true })).toBeEnabled();

    await context.setOffline(true);
    await page.getByRole('button', { name: 'Autour de moi' }).click();
    await expect(page.getByRole('heading', { level: 3, name: 'Vous êtes hors connexion' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Réessayer' })).toBeVisible();

    await context.setOffline(false);
    await expect(articles(page).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { level: 3, name: 'Vous êtes hors connexion' })).toHaveCount(0);
  });
});

test.describe('page publique d’un restaurant', () => {
  test('nom, localisation en texte, contacts WhatsApp et appel, horaires des quatre services, aperçu des menus', async ({ page }) => {
    const response = await page.goto(restaurantPath(seed.main.slug));
    expect(response?.status()).toBe(200);

    await expect(page.getByRole('heading', { level: 1, name: seed.main.name })).toBeVisible();
    await expect(page.getByText(/Plateau.*Sénégal/)).toBeVisible();

    // Boutons de contact : liens générés, WhatsApp dans un nouvel onglet sans accès à la page d'origine.
    const whatsapp = page.getByRole('link', { name: `Écrire sur WhatsApp à ${seed.main.name}` });
    await expect(whatsapp).toHaveAttribute('href', 'https://wa.me/221771234567');
    await expect(whatsapp).toHaveAttribute('target', '_blank');
    const rel = (await whatsapp.getAttribute('rel')) ?? '';
    expect(rel).toContain('noopener');
    expect(rel).toContain('noreferrer');
    await expect(page.getByRole('link', { name: `Appeler ${seed.main.name}` })).toHaveAttribute('href', 'tel:+221771234567');

    // Horaires : les QUATRE services, ceux qui ne sont pas proposés sont dits tels.
    const hours = page.getByRole('region', { name: 'Horaires' });
    await expect(hours.locator('li[data-service]')).toHaveCount(4);
    await expect(hours.locator('li[data-service="lunch"]')).toContainText('11:00 – 15:00');
    await expect(hours.locator('li[data-service="dinner"]')).toContainText('22:00 – 02:00');
    await expect(hours.locator('li[data-service="dinner"]')).toContainText('jusqu’au lendemain');
    await expect(hours.locator('li[data-service="breakfast"]')).toContainText('Non proposé');
    await expect(hours.locator('li[data-service="snack"]')).toContainText('Non proposé');

    // Aperçu : quatre plats du déjeuner (sur six) et le plat du dîner ; le lien mène à tous les menus.
    const preview = page.getByTestId('menu-preview');
    await expect(preview.locator('section[data-category="lunch"] article')).toHaveCount(4);
    await expect(preview.locator('section[data-category="dinner"] article')).toHaveCount(1);
    await expect(page.getByRole('link', { name: `Voir tous les menus de ${seed.main.name}` })).toHaveAttribute(
      'href',
      `/fr/restaurants/${seed.main.slug}/menus`,
    );
    await expectNoHorizontalScroll(page);
  });

  test('galerie légère : photo principale puis vignettes qui s’ouvrent dans un nouvel onglet protégé', async ({ page }) => {
    await page.goto(restaurantPath(seed.main.slug));
    const gallery = page.getByRole('region', { name: 'Photos du restaurant' });
    await expect(gallery.getByRole('img', { name: `Photo 1 de ${seed.main.name}` })).toBeVisible();
    const thumbnails = gallery.getByRole('list', { name: 'Autres photos' }).getByRole('link');
    await expect(thumbnails).toHaveCount(2);
    for (const link of await thumbnails.all()) {
      await expect(link).toHaveAttribute('target', '_blank');
      expect((await link.getAttribute('rel')) ?? '').toContain('noopener');
    }
    // Les images chargent vraiment (adresses signées valables).
    const broken = await page.evaluate(() =>
      Array.from(document.images).filter((image) => image.complete && image.naturalWidth === 0).length,
    );
    expect(broken).toBe(0);
  });

  test('la description n’est jamais interprétée : balises et gestionnaires d’événements restent du texte', async ({ page }) => {
    await page.goto(restaurantPath(seed.main.slug));
    // Les entités ne sont pas décodées en balises : le texte saisi s'affiche tel quel.
    await expect(page.getByText('&lt;script&gt;window.__injected = 1&lt;/script&gt;', { exact: false })).toBeVisible();
    await expect(page.getByText('javascript:window.__injected=2', { exact: false })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __injected?: number }).__injected)).toBeUndefined();
    expect(await page.locator('main script').count()).toBe(0);
    // Aucun lien ne naît du texte de la description : « [lien](javascript:...) » reste du texte.
    expect(await page.locator('main a[href^="javascript"]').count()).toBe(0);
    // Le texte d'un plat reste lui aussi du texte.
    await expect(page.getByText('Riz, poisson &lt;b&gt;frais&lt;/b&gt; et légumes')).toBeVisible();
    expect(await page.locator('main b').count()).toBe(0);
  });

  test('« ouvert maintenant » est calculé dans le navigateur, avec l’heure du restaurant (fuseau Africa/Dakar)', async ({ page }) => {
    const indicator = page.getByRole('status');
    // 12:30 : le déjeuner (11:00 – 15:00) est en cours.
    await page.clock.setFixedTime(new Date('2026-11-24T12:30:00Z'));
    await page.goto(restaurantPath(seed.main.slug));
    await expect(indicator.getByText('Ouvert maintenant')).toBeVisible();
    await expect(indicator).toContainText('jusqu’à 15:00');

    // 16:00 : fermé, prochain service le dîner à 22:00.
    await page.clock.setFixedTime(new Date('2026-11-24T16:00:00Z'));
    await page.reload();
    await expect(indicator.getByText('Fermé pour le moment')).toBeVisible();
    await expect(indicator).toContainText('Prochain service');
    await expect(indicator).toContainText('22:00');

    // 00:30 : le dîner (22:00 – 02:00) passe minuit et est encore en cours.
    await page.clock.setFixedTime(new Date('2026-11-25T00:30:00Z'));
    await page.reload();
    await expect(indicator.getByText('Ouvert maintenant')).toBeVisible();
    await expect(indicator).toContainText('jusqu’à 02:00');
  });

  test('page des menus : les quatre services avec horaires et tous les plats', async ({ page }) => {
    const response = await page.goto(`${restaurantPath(seed.main.slug)}/menus`);
    expect(response?.status()).toBe(200);

    await expect(page.getByRole('heading', { level: 1, name: `Menus de ${seed.main.name}` })).toBeVisible();
    for (const kind of ['breakfast', 'lunch', 'snack', 'dinner']) {
      await expect(page.locator(`section[data-category="${kind}"]`)).toHaveCount(1);
    }
    await expect(page.locator('section[data-category="lunch"] article')).toHaveCount(6);
    await expect(page.locator('section[data-category="lunch"]')).toContainText('11:00 – 15:00');
    await expect(page.locator('section[data-category="dinner"] article')).toHaveCount(1);
    await expect(page.locator('section[data-category="breakfast"]')).toContainText('Ce service n’est pas proposé.');
    // Boutons de contact aussi sur cette page.
    await expect(page.getByRole('link', { name: `Écrire sur WhatsApp à ${seed.main.name}` })).toHaveAttribute('href', 'https://wa.me/221771234567');
    await expect(page.getByRole('link', { name: `Appeler ${seed.main.name}` })).toHaveAttribute('href', 'tel:+221771234567');
    await expectNoHorizontalScroll(page);
  });

  test('restaurant expiré, suspendu, inconnu ou à l’adresse invalide : 404, sur la page et sur les menus', async ({ request }) => {
    for (const slug of [seed.expired.slug, seed.suspended.slug, seed.unknownSlug, 'Pas Un Identifiant', 'a']) {
      for (const suffix of ['', '/menus']) {
        const response = await request.get(`${restaurantPath(encodeURIComponent(slug))}${suffix}`);
        expect(response.status(), `${slug}${suffix}`).toBe(404);
        // La page « introuvable » ne révèle rien : ni le nom du restaurant, ni son statut.
        const body = await response.text();
        expect(body).not.toContain('Expiré');
        expect(body).not.toContain('Suspendu');
        expect(body).not.toMatch(/suspended|subscription/i);
      }
    }
  });
});

test.describe('mise en cache et invalidation', () => {
  test('la page est servie par le cache (ISR) puis régénérée à la demande après une modification de menu et un archivage', async ({ page, request }) => {
    const url = restaurantPath(seed.main.slug);
    const first = await request.get(url);
    expect(first.status()).toBe(200);
    const second = await request.get(url);
    expect(second.headers()['x-nextjs-cache']).toBe('HIT');
    expect(second.headers()['cache-control']).toMatch(/s-maxage=600/);
    expect(second.headers()['set-cookie']).toBeUndefined();

    // Une modification DIRECTE en base ne fait pas changer la page tout de suite : elle est bien servie depuis le cache.
    const direct = `Plat modifié en base ${seed.marker}`;
    expect((await admin.from('restaurant_menus').update({ name: direct }).eq('id', seed.main.menuIds[1]!)).error).toBeNull();
    expect(await (await request.get(url)).text()).not.toContain(direct);

    // Modification par le restaurateur (action serveur) : la page est régénérée dès la visite suivante.
    await logIn(page, seed.owner);
    await page.goto(`/fr/dashboard/restaurants/${seed.main.id}/menus/${seed.main.menuIds[0]!}/edit`);
    const renamed = `Plat renommé ${seed.marker}`;
    await page.locator('#menu-name').fill(renamed);
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL(new RegExp(`/restaurants/${seed.main.id}/menus$`), { timeout: 60_000 });

    const after = await request.get(url);
    const html = await after.text();
    expect(html).toContain(renamed);
    // La régénération a relu toute la base : la modification directe est elle aussi visible maintenant.
    expect(html).toContain(direct);
    const menusPage = await (await request.get(`${url}/menus`)).text();
    expect(menusPage).toContain(renamed);

    // Archivage par le restaurateur : « introuvable » dès la visite suivante, sans attendre dix minutes.
    await page.goto(`/fr/dashboard/restaurants/${seed.main.id}`);
    await page.getByRole('button', { name: 'Archiver', exact: true }).click();
    await page.getByRole('button', { name: 'Oui, archiver' }).click();
    await expect(page.getByText('Ce restaurant est archivé. Il n’est plus visible.')).toBeVisible({ timeout: 60_000 });
    await expect.poll(async () => (await request.get(url)).status(), { timeout: 30_000 }).toBe(404);
    expect((await request.get(`${url}/menus`)).status()).toBe(404);
  });
});

test.describe('sécurité des pages publiques', () => {
  test('aucun champ privé dans le HTML ni dans les données de la page (restaurant et menus)', async ({ request }) => {
    // Le restaurant principal peut avoir été archivé par le test précédent : on en recrée un éligible, propre à ce test.
    const slug = `pages-prive-${seed.marker}`;
    const id = await makeRestaurant(seed.owner.id, { slug, name: `Prive ${seed.marker}`, latitude: seed.origin.latitude, longitude: seed.origin.longitude + 0.03 });
    await activate(id, 30);

    const forbidden = [
      seed.owner.id,
      seed.owner.email,
      'owner_id',
      'ownerId',
      'is_publicly_visible',
      'isPubliclyVisible',
      'subscription',
      'expires_at',
      'amount_minor',
      'service_role',
      'SERVICE_ROLE',
      String(seed.origin.latitude),
      '"latitude"',
      '"longitude"',
    ];
    // Depuis le prompt 24, la position du COMMERCE est publiée dans les données structurées de la page du restaurant : ce seul
    // objet « GeoCoordinates » est retiré avant le contrôle (écrit tel quel ou échappé dans les données de la page). Partout
    // ailleurs, et sur la page des menus, une position reste interdite.
    const publishedPosition = /\\*"geo\\*":\{\\*"@type\\*":\\*"GeoCoordinates\\*",\\*"latitude\\*":-?[\d.]+,\\*"longitude\\*":-?[\d.]+\}/g;
    for (const suffix of ['', '/menus']) {
      const html = await request.get(`${restaurantPath(slug)}${suffix}`);
      expect(html.status()).toBe(200);
      const rsc = await request.get(`${restaurantPath(slug)}${suffix}`, { headers: { RSC: '1' } });
      const bodies = [await html.text(), await rsc.text()];
      if (suffix === '') expect(bodies[0]).toMatch(publishedPosition);
      for (const body of bodies) {
        const checked = suffix === '' ? body.replace(publishedPosition, '') : body;
        for (const marker of forbidden) expect(checked, `« ${marker} » dans ${slug}${suffix}`).not.toContain(marker);
        expect(body).not.toMatch(/"status":\s*"(active|pending_payment|suspended|draft)"/);
      }
    }
  });

  test('aucune page publique n’est rendue dynamiquement par erreur : en-têtes de cache, sans cookie', async ({ request }) => {
    // Une page régénérée à la demande (le restaurant) et des pages statiques : toutes servies par le cache, sans cookie ni « no-store ».
    const slug = `pages-cache-${seed.marker}`;
    const id = await makeRestaurant(seed.owner.id, { slug, name: `Cache ${seed.marker}`, latitude: seed.origin.latitude, longitude: seed.origin.longitude + 0.04 });
    await activate(id, 30);

    const urls = ['/fr', '/en', '/fr/search', '/en/search', restaurantPath(slug), `${restaurantPath(slug)}/menus`];
    for (const url of urls) {
      await request.get(url); // première visite : génération éventuelle
      const response = await request.get(url);
      expect(response.status(), url).toBe(200);
      const headers = response.headers();
      expect(headers['cache-control'], url).toMatch(/s-maxage=\d+/);
      expect(headers['cache-control'], url).not.toMatch(/no-store|private/);
      expect(headers['x-nextjs-cache'], url).toBe('HIT');
      expect(headers['set-cookie'], url).toBeUndefined();
    }
  });
});

test.describe('poids des pages publiques (réseaux faibles)', () => {
  /** Octets TRANSFÉRÉS (compressés) par type de ressource, mesurés par le protocole de débogage de Chromium. */
  async function transferred(browser: Browser, url: string, viewport: { width: number; height: number } | null) {
    // Visite À FROID : un contexte neuf par page (aucun cache du navigateur), comme la première visite d'un nouveau visiteur.
    const context = await browser.newContext(viewport ? { viewport } : {});
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send('Network.enable');
    const types = new Map<string, string>();
    const sizes: Record<string, number> = {};
    client.on('Network.responseReceived', (event) => types.set(event.requestId, event.type));
    client.on('Network.loadingFinished', (event) => {
      const type = types.get(event.requestId) ?? 'Autre';
      sizes[type] = (sizes[type] ?? 0) + event.encodedDataLength;
    });
    await page.goto(url, { waitUntil: 'networkidle' });
    await client.detach();
    await context.close();
    return sizes;
  }

  test('accueil, recherche, fiche et menus : poids hors images, JavaScript et HTML mesurés à froid et bornés', async ({ browser }, testInfo) => {
    const slug = `pages-poids-${seed.marker}`;
    const id = await makeRestaurant(seed.owner.id, { slug, name: `Poids ${seed.marker}`, description: 'Cuisine simple', latitude: seed.origin.latitude, longitude: seed.origin.longitude + 0.06 });
    await activate(id, 30);
    const cats = await admin.from('menu_categories').select('id, kind').eq('restaurant_id', id);
    const lunch = cats.data?.find((row) => row.kind === 'lunch')?.id as string;
    expect((await admin.from('menu_categories').update({ start_time: '11:00', end_time: '15:00', is_active: true }).eq('id', lunch)).error).toBeNull();
    for (let n = 1; n <= 6; n++) {
      expect((await admin.from('restaurant_menus').insert({ restaurant_id: id, category_id: lunch, name: `Plat ${n}`, position: n })).error).toBeNull();
    }
    await uploadPhoto(id, 0, true);

    const report: Record<string, Record<string, number>> = {};
    for (const [label, url] of [
      ['accueil', '/fr'],
      ['recherche', '/fr/search'],
      ['fiche', restaurantPath(slug)],
      ['menus', `${restaurantPath(slug)}/menus`],
    ] as const) {
      const sizes = await transferred(browser, url, testInfo.project.name === 'mobile' ? { width: 360, height: 740 } : null);
      const toKo = (bytes = 0) => Math.round(bytes / 102.4) / 10;
      const withoutImages = Object.entries(sizes).filter(([type]) => type !== 'Image').reduce((sum, [, bytes]) => sum + bytes, 0);
      report[label] = { documentKo: toKo(sizes.Document), scriptKo: toKo(sizes.Script), styleKo: toKo(sizes.Stylesheet), horsImagesKo: toKo(withoutImages), imagesKo: toKo(sizes.Image) };
      // Garde-fous : le HTML reste léger et rien ne grossit sans que ce soit voulu (objectif de départ : 150 Ko hors images ; le socle
      // React et Next.js dépasse déjà 100 Ko de JavaScript, voir docs/scalability.md section 9).
      expect(sizes.Document ?? 0, `${label} : HTML`).toBeLessThan(60 * 1024);
      expect(withoutImages, `${label} : poids hors images`).toBeLessThan(260 * 1024);
    }
    console.info(`[POIDS ${testInfo.project.name}] ${JSON.stringify(report)}`);
  });
});

test.describe('adresses inventées', () => {
  test('une langue inconnue répond « introuvable » sans rien produire ni mettre en cache (le cache ne se remplit pas d’adresses inventées)', async ({ request }) => {
    for (const path of ['/zz', '/zz/search', '/zz/restaurants/chez-awa', `/zz-${runId}`, '/restaurants/chez-awa']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(404);
      expect(response.headers()['x-nextjs-cache'], path).toBeUndefined();
      expect(response.headers()['cache-control'] ?? '', path).not.toMatch(/s-maxage/);
      expect(response.headers()['set-cookie'], path).toBeUndefined();
    }
    // Les adresses valables ne sont pas touchées : la racine redirige, les fichiers de l'application sont servis.
    expect((await request.get('/icon.png')).status()).toBe(200);
    expect((await request.get('/fr')).status()).toBe(200);
  });

  test('un identifiant de restaurant qui n’a pas le format des nôtres répond 404 (aucune lecture de la base)', async ({ request }) => {
    for (const slug of ['Pas%20Un%20Identifiant', 'a', 'x'.repeat(120), '..%2F..%2Fetc', "a'b", '%3Cscript%3E']) {
      const response = await request.get(`/fr/restaurants/${slug}`);
      expect(response.status(), slug).toBe(404);
    }
  });
});

test.describe('accessibilité (axe) des pages publiques', () => {
  const analyze = async (page: Page) => {
    const results = await new AxeBuilder({ page }).analyze();
    return results.violations.map((violation) => ({ id: violation.id, nodes: violation.nodes.map((node) => node.target) }));
  };

  test('accueil, recherche, restaurant et menus : aucune violation', async ({ page, context }) => {
    await grantPosition(context, seed.origin.latitude, seed.origin.longitude);

    await page.goto('/fr');
    await page.getByRole('button', { name: 'Autour de moi' }).click();
    await expect(articles(page).first()).toBeVisible();
    expect(await analyze(page), 'accueil avec résultats').toEqual([]);

    await page.goto('/fr/search');
    await expect(page.getByLabel('Pays', { exact: true })).toBeEnabled();
    expect(await analyze(page), 'recherche').toEqual([]);

    // Le restaurant principal peut être archivé (test précédent) : un restaurant dédié à cette vérification.
    const slug = `pages-axe-${seed.marker}`;
    const id = await makeRestaurant(seed.owner.id, {
      slug,
      name: `Axe ${seed.marker}`,
      description: 'Une *belle* adresse\n- poisson\n- riz',
      latitude: seed.origin.latitude,
      longitude: seed.origin.longitude + 0.05,
    });
    await activate(id, 30);
    const cats = await admin.from('menu_categories').select('id, kind').eq('restaurant_id', id);
    const lunch = cats.data?.find((row) => row.kind === 'lunch')?.id as string;
    expect((await admin.from('menu_categories').update({ start_time: '11:00', end_time: '15:00', is_active: true }).eq('id', lunch)).error).toBeNull();
    expect((await admin.from('restaurant_menus').insert({ restaurant_id: id, category_id: lunch, name: 'Plat axe', description: 'Simple', position: 1 })).error).toBeNull();
    await uploadPhoto(id, 0, true);
    await uploadPhoto(id, 1, false);

    await page.goto(restaurantPath(slug));
    await expect(page.getByRole('heading', { level: 1, name: `Axe ${seed.marker}` })).toBeVisible();
    await expect(page.getByRole('status').getByText(/Ouvert maintenant|Fermé pour le moment/)).toBeVisible();
    expect(await analyze(page), 'restaurant').toEqual([]);

    await page.goto(`${restaurantPath(slug)}/menus`);
    await expect(page.getByRole('heading', { level: 1, name: `Menus de Axe ${seed.marker}` })).toBeVisible();
    expect(await analyze(page), 'menus').toEqual([]);
  });
});
