import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import sharp from 'sharp';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import { archiveRestaurantsOf, createPayableRestaurant, enableSenegalPaymentMethods } from './helpers/payments';

// Application installable et mode hors connexion (prompt 25), vrai serveur de production et vrai service worker. Les autres
// parcours bloquent les service workers (playwright.config.ts) ; ceux-ci les autorisent. Ils publient un restaurant et
// réécrivent public/sw.js (essai de mise à jour, remis en place) : ils tournent après tous les autres (projet « pwa »).

test.use({ serviceWorkers: 'allow' });
test.describe.configure({ mode: 'serial' });

const admin = adminClient();
const runId = Date.now().toString(36);
const json = <T>(...path: string[]) => JSON.parse(readFileSync(join(process.cwd(), ...path), 'utf8')) as T;
type Messages = {
  pwa: {
    banner: { offline: string };
    update: { apply: string };
    saved: { title: string };
    recent: { empty: string; menus: string };
    guard: { message: string };
    page: { title: string; retry: string };
  };
};
const fr = json<Messages>('src', 'messages', 'fr.json').pwa;
const ar = json<Messages>('src', 'messages', 'ar.json').pwa;
const colors = json<{ themeColor: string; backgroundColor: string }>('src', 'components', 'brand', 'brand-colors.json');

const slug = `pwa-${runId}`;
const name = `Chez Hors Ligne ${runId}`;
const restaurantPath = `/fr/restaurants/${slug}`;
const owners: TestAccount[] = [];
let restaurantId = '';

/** Restaurant visible, avec une photo, en un point isolé de l'océan Austral. */
test.beforeAll(async () => {
  await enableSenegalPaymentMethods();
  const owner = await createAccount('pwa-public');
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  const chain = await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']);
  const idOf = (code: string) => (chain.data ?? []).find((row) => row.code === code)?.id as string;
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: owner.id,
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
      latitude: -52,
      longitude: 110,
      timezone: 'Africa/Dakar',
    })
    .select('id')
    .single();
  expect(inserted.error, 'création du restaurant').toBeNull();
  restaurantId = inserted.data?.id as string;
  const subscription = await admin
    .from('subscriptions')
    .update({
      status: 'active',
      amount_minor: 3000,
      currency_code: 'XOF',
      started_at: new Date(Date.now() - 86_400_000).toISOString(),
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    })
    .eq('restaurant_id', restaurantId);
  expect(subscription.error).toBeNull();
  expect((await admin.from('restaurants').update({ status: 'active' }).eq('id', restaurantId)).error).toBeNull();

  const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#2a7f5e' } }).webp().toBuffer();
  const path = `${restaurantId}/${randomUUID()}.webp`;
  expect((await admin.storage.from('restaurant-photos').upload(path, photo, { contentType: 'image/webp' })).error).toBeNull();
  const row = await admin.from('restaurant_photos').insert({
    restaurant_id: restaurantId,
    storage_path: path,
    position: 0,
    is_primary: true,
    alt_text: 'Photo',
    content_type: 'image/webp',
    width: 800,
    height: 600,
    byte_size: photo.length,
  });
  expect(row.error).toBeNull();
});

test.afterAll(async () => {
  for (const account of owners.splice(0)) await archiveRestaurantsOf(account);
  if (restaurantId) {
    const list = await admin.storage.from('restaurant-photos').list(restaurantId, { limit: 100 });
    const paths = (list.data ?? []).map((item) => `${restaurantId}/${item.name}`);
    if (paths.length > 0) await admin.storage.from('restaurant-photos').remove(paths);
    // Les dépendances d'abord, et un échec se voit : un restaurant d'essai resté public fausserait la recherche.
    for (const table of ['restaurant_photos', 'restaurant_menus', 'subscriptions']) {
      expect((await admin.from(table).delete().eq('restaurant_id', restaurantId)).error, table).toBeNull();
    }
    expect((await admin.from('restaurants').delete().eq('id', restaurantId)).error).toBeNull();
  }
  await deleteCreatedAccounts().catch(() => undefined);
});

/** Ouvre une page et attend que le service worker soit installé et aux commandes. */
async function openControlled(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** Tout ce que le navigateur a gardé : nom du cache et adresse. */
const cached = (page: Page) =>
  page.evaluate(async () => {
    const entries: { cache: string; url: string }[] = [];
    for (const cache of await caches.keys()) {
      for (const request of await (await caches.open(cache)).keys()) entries.push({ cache, url: request.url });
    }
    return entries;
  });

const cachedPagePaths = async (page: Page) =>
  (await cached(page)).filter((entry) => entry.cache === 'voiresto-pages').map((entry) => new URL(entry.url).pathname);

/** Nombre de restaurants retenus sur l'appareil (sans créer la base si elle n'existe pas). */
const recentCount = (page: Page) =>
  page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((entry) => entry.name === 'voiresto-offline')) return 0;
    return new Promise<number>((resolve, reject) => {
      const opening = indexedDB.open('voiresto-offline');
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const database = opening.result;
        const counting = database.transaction('recent').objectStore('recent').count();
        counting.onsuccess = () => {
          database.close();
          resolve(counting.result);
        };
      };
    });
  });

const offlineTitle = (page: Page, title = fr.page.title) => page.getByRole('heading', { level: 1, name: title });

test('application installable : manifeste lu sans erreur par le navigateur, aux couleurs de la charte', async ({ baseURL }) => {
  // Le navigateur sans interface de Playwright ne calcule PAS l'installabilité (aucune erreur même sans manifeste, constaté le
  // 04/12/2026). Le Chrome installé (poste et intégration continue) le fait, avec un profil neuf (hors navigation privée).
  // Remplace l'audit « PWA » de Lighthouse, supprimé de Lighthouse depuis sa version 12 (docs/runbooks/pwa.md).
  const profile = mkdtempSync(join(tmpdir(), 'voiresto-pwa-'));
  const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', baseURL, serviceWorkers: 'allow' });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const devtools = await context.newCDPSession(page);
    const problems = async () =>
      (await devtools.send('Page.getInstallabilityErrors')).installabilityErrors.map((error) => error.errorId);

    // Témoin : une adresse sans manifeste est bien refusée par ce contrôle.
    await page.goto('/sitemap/0.xml');
    expect(await problems()).toContain('no-manifest');

    await openControlled(page, '/fr');
    expect(await problems()).toEqual([]);
    const manifest = await devtools.send('Page.getAppManifest');
    expect(manifest.errors).toEqual([]);
    expect(new URL(manifest.url).pathname).toBe('/fr/manifest.webmanifest');
    expect(JSON.parse(manifest.data ?? '{}')).toMatchObject({
      name: 'Voiresto',
      display: 'standalone',
      start_url: '/fr',
      theme_color: colors.themeColor,
      background_color: colors.backgroundColor,
    });
    await expect(page.locator('head meta[name="theme-color"]')).toHaveAttribute('content', colors.themeColor);
    await expect(page.locator('head meta[name="viewport"]')).toHaveCount(1);
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('après un premier passage, hors connexion : la page hors connexion s’ouvre, complète, dans la langue demandée', async ({
  page,
  context,
}) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await openControlled(page, '/fr');
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);
  page.on('requestfailed', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/_next/static/')) problems.push(`fichier manquant : ${pathname}`);
  });

  await context.setOffline(true);
  // L'indicateur apparaît sur la page déjà ouverte.
  await expect(page.getByTestId('offline-banner')).toContainText(fr.banner.offline);

  await page.goto('/fr/search');
  await expect(offlineTitle(page)).toBeVisible();
  await expect(page.getByTestId('offline-banner')).toBeVisible();
  // La liste n'apparaît qu'une fois la page animée par ses scripts : ils viennent donc bien de l'appareil.
  await expect(page.getByText(fr.recent.empty)).toBeVisible();
  await page.getByRole('button', { name: fr.page.retry }).click();
  await expect(offlineTitle(page)).toBeVisible();

  await page.goto('/ar/search');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(offlineTitle(page, ar.page.title)).toBeVisible();
  expect(problems).toEqual([]);
});

test('restaurant déjà consulté : visible hors connexion avec « Données enregistrées » ; jamais consulté : page hors connexion', async ({
  page,
  context,
}) => {
  await openControlled(page, '/fr');
  await page.goto(restaurantPath);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByTestId('saved-copy')).toHaveCount(0);
  await page.goto(`${restaurantPath}/menus`);
  await expect.poll(() => cachedPagePaths(page)).toEqual(expect.arrayContaining([restaurantPath, `${restaurantPath}/menus`]));
  await expect.poll(() => recentCount(page)).toBe(1);

  await context.setOffline(true);
  await page.goto(restaurantPath);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByTestId('saved-copy')).toContainText(fr.saved.title);
  await expect(page.getByTestId('saved-copy')).toContainText(/\d{4}/);
  await expect(page.getByTestId('offline-banner')).toBeVisible();
  // La photo déjà vue reste affichée.
  const photo = page.locator('main img').first();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  await page.goto(`/fr/restaurants/jamais-vu-${runId}`);
  await expect(offlineTitle(page)).toBeVisible();
  // La page hors connexion liste le restaurant consulté ; son lien ouvre la copie enregistrée.
  await expect(page.getByRole('heading', { level: 3, name })).toBeVisible();
  await page.getByRole('link', { name: fr.recent.menus }).click();
  await expect(page).toHaveURL(new RegExp(`${restaurantPath}/menus$`));
  await expect(page.getByTestId('saved-copy')).toContainText(fr.saved.title);

  await context.setOffline(false);
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);
  await page.goto(restaurantPath);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByTestId('saved-copy')).toHaveCount(0);
});

test('arrivée directe sur un restaurant (lien partagé), première visite : la page et sa photo sont gardées', async ({
  page,
  context,
}) => {
  await page.goto(restaurantPath);
  await expect.poll(() => cachedPagePaths(page)).toContain(restaurantPath);
  await expect.poll(async () => (await cached(page)).some((entry) => entry.cache === 'voiresto-images')).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('saved-copy')).toContainText(fr.saved.title);
  const photo = page.locator('main img').first();
  await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
});

test('espace privé : rien n’est gardé, aucune modification hors connexion, la déconnexion efface les consultations', async ({
  page,
  context,
}) => {
  const account = await createAccount('pwa-prive');
  owners.push(account);
  const payable = await createPayableRestaurant(account, `pwa-${runId}`);
  await openControlled(page, restaurantPath);
  await expect.poll(() => cachedPagePaths(page)).toContain(restaurantPath);
  await expect.poll(() => recentCount(page)).toBe(1);
  await logIn(page, account);

  await page.goto('/fr/dashboard/profile');
  const save = page.getByRole('button', { name: 'Enregistrer' });
  await expect(save).toBeEnabled();
  await context.setOffline(true);
  await expect(page.getByRole('alert').filter({ hasText: fr.guard.message.slice(0, 20) })).toBeVisible();
  await expect(save).toBeDisabled();
  await context.setOffline(false);
  await expect(save).toBeEnabled();

  await page.goto('/fr/dashboard/subscriptions');
  const pay = page.locator(`article[data-restaurant-id="${payable.id}"]`).getByRole('button', { name: 'Payer' });
  await expect(pay).toBeEnabled();
  await context.setOffline(true);
  await expect(pay).toBeDisabled();
  await context.setOffline(false);
  await expect(pay).toBeEnabled();

  // Ni page privée, ni authentification, ni API dans le moindre cache, et aucune réponse gardée ne nomme le compte.
  const forbidden = /^\/(?:fr|en|es|pt|ar)\/(?:dashboard|admin|login|signup|verify-email|forgot-password|reset-password)(?:\/|$)|^\/api(?:\/|$)/;
  const entries = await cached(page);
  expect(entries.length).toBeGreaterThan(0);
  expect(entries.map((entry) => new URL(entry.url).pathname).filter((path) => forbidden.test(path))).toEqual([]);
  const naming = await page.evaluate(async (email) => {
    const found: string[] = [];
    for (const cache of await caches.keys()) {
      const opened = await caches.open(cache);
      for (const request of await opened.keys()) {
        const response = await opened.match(request);
        if (response && (await response.text()).includes(email)) found.push(request.url);
      }
    }
    return found;
  }, account.email);
  expect(naming).toEqual([]);

  await page.goto('/fr/dashboard');
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).not.toHaveURL(/dashboard/);
  await expect.poll(() => recentCount(page)).toBe(0);
  expect(await cachedPagePaths(page)).toEqual([]);
  expect((await cached(page)).filter((entry) => entry.url.includes('restaurant-photos'))).toEqual([]);
});

test('mise à jour : annoncée sans rien recharger, appliquée sur « Mettre à jour »', async ({ page }) => {
  const file = join(process.cwd(), 'public', 'sw.js');
  const original = readFileSync(file, 'utf8');
  type Marked = { __samePage?: boolean };

  await openControlled(page, '/fr/login');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeEnabled();
  const email = page.locator('#login-email');
  await email.fill('awa@exemple.test');
  await page.evaluate(() => {
    (window as unknown as Marked).__samePage = true;
  });

  try {
    // Une nouvelle version du service worker est publiée.
    writeFileSync(file, `${original}\n/* essai de mise à jour ${runId} */\n`);
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())?.update();
    });
    const apply = page.getByRole('button', { name: fr.update.apply });
    await expect(apply).toBeVisible();
    // Rien n'a été rechargé : la saisie est intacte.
    await expect(email).toHaveValue('awa@exemple.test');

    const reloaded = page.waitForEvent('load');
    await apply.click();
    await reloaded;
    expect(await page.evaluate(() => (window as unknown as Marked).__samePage)).toBeUndefined();
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const registration = await navigator.serviceWorker.getRegistration();
          return registration?.waiting ? 'en attente' : registration?.active?.state;
        }),
      )
      .toBe('activated');
    await expect(apply).toHaveCount(0);
  } finally {
    writeFileSync(file, original);
  }
});
