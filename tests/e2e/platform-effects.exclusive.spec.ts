import { randomBytes } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import sharp from 'sharp';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { auditRows, createSuperadmin, openAdmin } from './helpers/admin-session';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import {
  archiveRestaurantsOf,
  createPayableRestaurant,
  enableSenegalPaymentMethods,
  eventFor,
  sendWebhook,
} from './helpers/payments';

// Effets de l'administration de la plateforme (prompt 22) sur le SITE PUBLIC, de bout en bout : tarif et paiement d'une mise
// en avant, offre et échéance, rayon, publicité, langue désactivée, pays fermé. Ces réglages sont communs à tout le site : ce
// fichier tourne SEUL, après les autres (projet « exclusive » de playwright.config.ts), un test après l'autre, et remet tout
// en place. Les restaurants d'essai sont placés en un point isolé de l'océan Austral.
const db = adminClient();
const runId = Date.now().toString(36);
const ORIGIN = { latitude: -50, longitude: 100 };
const owners: TestAccount[] = [];
const prices: string[] = [];
const advertiser = `Annonceur d’essai ${runId}`;

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
  await enableSenegalPaymentMethods();
});

test.afterEach(async () => {
  for (const account of owners.splice(0)) await archiveRestaurantsOf(account);
});

// Filet de sécurité si un test s'est arrêté en route : réglages d'origine rétablis.
test.afterAll(async () => {
  await db.from('platform_settings').update({ value: 5 }).eq('key', 'sponsored.radius_km');
  await db.from('platform_settings').update({ value: [] }).eq('key', 'languages.disabled');
  await db.from('countries').update({ is_active: true }).eq('iso2', 'ZM');
  if (prices.length > 0) await db.from('pricing_plans').update({ is_active: false }).in('id', prices);
  await db.from('advertisements').delete().eq('advertiser_name', advertiser);
  await deleteCreatedAccounts().catch(() => undefined);
});

const randomIp = () => {
  const [a, b, c] = randomBytes(3);
  return `10.${a}.${b}.${((c ?? 0) % 250) + 1}`;
};

/** Visiteur neuf : aucun cookie, aucun cache, sa propre adresse (limitation de débit). */
async function visitor(browser: Browser, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ ...options, extraHTTPHeaders: { 'x-vercel-forwarded-for': randomIp() } });
  return { context, page: await context.newPage() };
}

/** Résultats « Autour de moi » tels qu'un client les voit : nom et badge, dans l'ordre. */
async function nearby(browser: Browser, latitude = ORIGIN.latitude) {
  const { context, page } = await visitor(browser, {
    geolocation: { latitude, longitude: ORIGIN.longitude },
    permissions: ['geolocation'],
  });
  await page.goto('/fr/search');
  const button = page.getByRole('button', { name: 'Autour de moi' });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByRole('article')).toHaveCount(3);
  const results: { name: string; sponsored: boolean }[] = [];
  for (const article of await page.getByRole('article').all()) {
    results.push({
      name: (await article.getByRole('heading', { level: 3 }).innerText()).trim(),
      sponsored: (await article.getByText('Sponsorisé', { exact: true }).count()) > 0,
    });
  }
  await context.close();
  return results;
}

/** Trois restaurants payés et visibles : à 110 m, à 220 m, et un troisième à `third` degrés de latitude. */
async function threeRestaurants(label: string, third: number) {
  const owner = await createAccount(`p22-${label}`);
  owners.push(owner);
  const make = async (rank: string, offset: number) => {
    const restaurant = await createPayableRestaurant(owner, `${label}-${rank}-${runId}`, {
      active: { expiresInDays: 20 },
    });
    const moved = await db
      .from('restaurants')
      .update({ latitude: ORIGIN.latitude + offset, longitude: ORIGIN.longitude })
      .eq('id', restaurant.id);
    expect(moved.error).toBeNull();
    return restaurant;
  };
  const near = await make('proche', 0.001);
  const second = await make('suivant', 0.002);
  const far = await make('loin', third);
  const plain = [near, second, far].map(({ name }) => ({ name, sponsored: false }));
  const boosted = [
    { name: near.name, sponsored: false },
    { name: far.name, sponsored: true },
    { name: second.name, sponsored: false },
  ];
  return { owner, near, second, far, plain, boosted };
}

async function confirmReasoned(page: Page, reason: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Motif').fill(reason);
  await dialog.getByRole('button', { name: 'Continuer' }).click();
  await dialog.getByRole('button', { name: 'Oui, confirmer' }).click();
}

const confirmPlain = (page: Page) =>
  page.getByRole('dialog').getByRole('button', { name: 'Confirmer', exact: true }).click();

test('mise en avant payée : tarif publié, paiement, deuxième place « Sponsorisé », puis arrêt', async ({
  page,
  browser,
  request,
}) => {
  const { owner, far, plain, boosted } = await threeRestaurants('payee', 0.02);
  const chief = await createSuperadmin('p22-tarif');
  await openAdmin(page, chief);

  await page.goto('/fr/admin/pricing');
  const form = page.getByRole('form', { name: 'Mise en avant' });
  // Page interactive avant la saisie : une valeur tapée trop tôt serait effacée.
  await expect(form.getByRole('button', { name: 'Publier ce prix' })).toBeEnabled();
  await form.getByLabel('Devise').selectOption('XOF');
  await form.getByLabel('Montant pour un mois').fill('1750');
  await form.getByRole('button', { name: 'Publier ce prix' }).click();
  await confirmPlain(page);
  await expect(page.getByText('Nouveau prix publié.')).toBeVisible();
  const price = await db
    .from('pricing_plans')
    .select('id')
    .eq('plan_code', 'restaurant_sponsorship')
    .eq('currency_code', 'XOF')
    .eq('amount_minor', 1750)
    .eq('is_active', true)
    .is('effective_to', null)
    .single();
  expect(price.error).toBeNull();
  prices.push(price.data!.id as string);
  expect(await auditRows('admin.price_create', chief.id)).toMatchObject([{ outcome: 'success' }]);

  const restaurateur = await visitor(browser);
  await logIn(restaurateur.page, owner);
  await restaurateur.page.goto('/fr/dashboard/subscriptions');
  const block = restaurateur.page
    .locator(`article[data-restaurant-id="${far.id}"]`)
    .getByRole('region', { name: `Mise en avant : ${far.name}` });
  await expect(block.getByText(/1\s?750/).first()).toBeVisible();
  await block.getByRole('button', { name: 'Être mis en avant' }).click();
  await block.getByRole('button', { name: 'Wave' }).click();
  await restaurateur.page.waitForURL(/\/fr\/dashboard\/subscriptions\/return\?ref=PAY-[0-9A-F]{20}$/);
  const reference = new URL(restaurateur.page.url()).searchParams.get('ref')!;

  // Tant que le prestataire n'a pas confirmé, personne n'est sponsorisé.
  expect(await nearby(browser)).toEqual(plain);
  expect((await sendWebhook(request, await eventFor(reference, 'payment.succeeded'))).status()).toBe(200);
  await expect(restaurateur.page.getByText(/Votre restaurant est mis en avant jusqu’au/)).toBeVisible();
  await restaurateur.context.close();

  expect(await nearby(browser)).toEqual(boosted);
  // Hors du rayon (30 km) : le classement reste celui de la distance, sans badge.
  expect(await nearby(browser, ORIGIN.latitude - 0.27)).toEqual(plain);

  await page.goto('/fr/admin/sponsored');
  const row = page
    .getByRole('list', { name: 'Liste des mises en avant' })
    .getByRole('listitem')
    .filter({ hasText: far.name });
  await expect(row.getByText('En cours')).toBeVisible();
  await expect(row.getByText('Payée')).toBeVisible();
  await row.getByRole('button', { name: 'Arrêter' }).click();
  await confirmReasoned(page, 'Fin à la demande du restaurateur');
  await expect(page.getByText('Mise en avant arrêtée.')).toBeVisible();
  expect(await nearby(browser)).toEqual(plain);
});

test('mois offert avec un motif : visible aussitôt, disparu dès son échéance', async ({ page, browser }) => {
  const { far, plain, boosted } = await threeRestaurants('offerte', 0.02);
  const chief = await createSuperadmin('p22-offre');
  await openAdmin(page, chief);

  await page.goto('/fr/admin/sponsored');
  await page.getByLabel('Nom du restaurant').fill(far.name);
  await page.getByRole('button', { name: 'Chercher' }).click();
  const found = page
    .getByRole('list', { name: 'Restaurants trouvés' })
    .getByRole('listitem')
    .filter({ hasText: far.name });
  await found.getByRole('button', { name: 'Offrir un mois' }).click();
  // Sans motif, rien ne part.
  await page.getByRole('dialog').getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('dialog').getByText(/au moins 5 caractères/)).toBeVisible();
  await confirmReasoned(page, 'Geste commercial');
  await expect(page.getByText('Mise en avant offerte.')).toBeVisible();

  const granted = await db
    .from('sponsored_restaurants')
    .select('id, status, offered_by, payment_id')
    .eq('restaurant_id', far.id)
    .single();
  expect(granted.data).toMatchObject({ status: 'active', offered_by: chief.id, payment_id: null });
  expect(await auditRows('sponsorship.grant', chief.id)).toHaveLength(1);
  expect(await nearby(browser)).toEqual(boosted);

  // Échue : elle disparaît à la lecture suivante, sans attendre la tâche planifiée.
  const day = 86_400_000;
  const expired = await db
    .from('sponsored_restaurants')
    .update({
      starts_at: new Date(Date.now() - 40 * day).toISOString(),
      ends_at: new Date(Date.now() - day).toISOString(),
    })
    .eq('id', granted.data!.id);
  expect(expired.error).toBeNull();
  expect(await nearby(browser)).toEqual(plain);
});

test('rayon des sponsorisés : changé par le superadministrateur, effet immédiat, puis rétabli', async ({
  page,
  browser,
}) => {
  // Le troisième restaurant est à 6,7 km : hors du rayon de 5 km, dans celui de 8 km.
  const { far, plain, boosted } = await threeRestaurants('rayon', 0.06);
  const day = 86_400_000;
  const written = await db.from('sponsored_restaurants').insert({
    restaurant_id: far.id,
    status: 'active',
    starts_at: new Date(Date.now() - day).toISOString(),
    ends_at: new Date(Date.now() + 20 * day).toISOString(),
    offered_at: new Date().toISOString(),
  });
  expect(written.error).toBeNull();
  expect(await nearby(browser)).toEqual(plain);

  await openAdmin(page, await createSuperadmin('p22-rayon'));
  const setRadius = async (value: string) => {
    await page.goto('/fr/admin/settings');
    const form = page.locator('form').filter({ has: page.getByRole('group', { name: 'Rayon des sponsorisés' }) });
    await expect(form.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
    await form.getByLabel('Distance en kilomètres').fill(value);
    await form.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(form.getByText('Paramètre enregistré.')).toBeVisible();
  };

  await setRadius('8');
  expect(await nearby(browser)).toEqual(boosted);
  await page.reload();
  await expect(
    page.getByRole('list', { name: 'Derniers changements' }).getByRole('listitem').first(),
  ).toContainText('Rayon des sponsorisés');

  await setRadius('5');
  expect(await nearby(browser)).toEqual(plain);
});

/** La page publique avec ce qu'elle reçoit de /api/ads. */
async function withBanner(browser: Browser, path: string) {
  const { context, page } = await visitor(browser);
  const answered = page.waitForResponse((response) => response.url().includes('/api/ads'));
  await page.goto(path);
  const body = (await (await answered).json()) as { ad: { advertiser: string; href: string } | null };
  return { context, page, ad: body.ad, banner: page.getByRole('complementary', { name: 'Publicité' }) };
}

async function expectNoBanner(browser: Browser, path: string): Promise<void> {
  const shown = await withBanner(browser, path);
  expect(shown.ad, path).toBeNull();
  await expect(shown.banner, path).toHaveCount(0);
  await shown.context.close();
}

test('publicité : créée, illustrée, activée, montrée à l’emplacement choisi, puis retirée', async ({
  page,
  browser,
}) => {
  const chief = await createSuperadmin('p22-annonce');
  await openAdmin(page, chief);

  await page.goto('/fr/admin/advertisements/new');
  await expect(page.getByRole('button', { name: 'Créer' })).toBeEnabled();
  await page.getByLabel('Annonceur (affiché avec l’image)').fill(advertiser);
  await page.getByLabel('Titre interne').fill(`Essai ${runId}`);
  await page.getByLabel('Adresse de destination').fill('https://exemple.com/offre');
  await page.getByLabel('Dernier jour').fill(new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10));
  await page.getByRole('button', { name: 'Créer' }).click();
  await expect(page).toHaveURL(/\/fr\/admin\/advertisements\/[0-9a-f-]{36}$/);

  const picture = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#2a7f5e' } })
    .png()
    .toBuffer();
  await expect(page.getByRole('button', { name: 'Choisir une image' })).toBeEnabled();
  await page.locator('input[type="file"]').setInputFiles({ name: 'banniere.png', mimeType: 'image/png', buffer: picture });
  await expect(page.getByText('Image enregistrée.')).toBeVisible();

  // Page relue avant chaque changement (le message affiché est celui du nouvel envoi) et interactive avant la saisie.
  const change = async (label: string, value: string) => {
    await page.reload();
    const submit = page.getByRole('button', { name: 'Enregistrer' });
    await expect(submit).toBeEnabled();
    await page.getByLabel(label).selectOption(value);
    await submit.click();
    await expect(page.getByText('Changement enregistré.')).toBeVisible();
  };
  // En brouillon, personne ne la voit.
  await expectNoBanner(browser, '/fr');
  await change('État', 'active');

  const home = await withBanner(browser, '/fr');
  await expect(home.banner).toBeVisible();
  await expect(home.banner.getByText('Publicité')).toBeVisible();
  const link = home.banner.getByRole('link');
  await expect(link).toHaveAttribute('href', 'https://exemple.com/offre');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener noreferrer sponsored/);
  const image = home.banner.getByRole('img', { name: advertiser });
  await image.scrollIntoViewIfNeeded();
  // Réellement chargée (politique de sécurité comprise), recadrée en bannière de 900 points.
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(900);
  expect((await new AxeBuilder({ page: home.page }).analyze()).violations).toEqual([]);
  await home.context.close();
  await expectNoBanner(browser, '/fr/search');

  await change('Emplacement', 'search_bottom');
  const search = await withBanner(browser, '/fr/search');
  await expect(search.banner).toBeVisible();
  await search.context.close();
  await expectNoBanner(browser, '/fr');

  await change('État', 'paused');
  await expectNoBanner(browser, '/fr/search');
  expect((await auditRows('admin.ad_create', chief.id)).length).toBe(1);
  expect((await auditRows('admin.ad_update', chief.id)).length).toBeGreaterThanOrEqual(3);
});

test('langue désactivée : ses pages renvoient à l’accueil en français, puis reviennent', async ({
  page,
  browser,
  request,
}) => {
  const paths = ['/pt', '/pt/search'];
  for (const path of paths) expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(200);

  await openAdmin(page, await createSuperadmin('p22-langue'));
  await page.goto('/fr/admin/languages');
  const card = page
    .getByRole('list', { name: 'Liste des langues' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 2, name: 'Português' }) });
  await card.getByRole('button', { name: 'Désactiver' }).click();
  await confirmPlain(page);
  await expect(card.getByText('Désactivée', { exact: true })).toBeVisible();
  await expect(card.getByText('Changement enregistré.')).toBeVisible();

  for (const path of paths) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect([307, 308], path).toContain(response.status());
    // Next.js répète l'en-tête sur une page en cache (mêmes valeurs) : le navigateur est vérifié ci-dessous.
    expect(response.headers().location?.split(', ')[0], path).toBe('/fr');
  }
  const off = await visitor(browser);
  await off.page.goto('/pt/search');
  await expect(off.page).toHaveURL(/\/fr$/);
  await expect(off.page.getByRole('link', { name: 'English' }).first()).toBeVisible();
  await expect(off.page.getByRole('link', { name: 'Português' })).toHaveCount(0);
  await off.context.close();

  await card.getByRole('button', { name: 'Activer', exact: true }).click();
  await confirmPlain(page);
  await expect(card.getByText('Activée', { exact: true })).toBeVisible();
  for (const path of paths) expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(200);
  const on = await visitor(browser);
  await on.page.goto('/fr');
  await expect(on.page.getByRole('link', { name: 'Português' }).first()).toBeVisible();
  await on.context.close();
});

test('pays fermé : il disparaît des listes publiques, puis revient', async ({ page, request }) => {
  const country = await db.from('countries').select('id').eq('iso2', 'ZM').single();
  expect(country.error).toBeNull();
  const id = country.data!.id as string;
  const listed = async () => {
    const response = await request.get('/api/geography/countries?locale=fr', {
      headers: { 'x-vercel-forwarded-for': randomIp() },
    });
    expect(response.status()).toBe(200);
    const body = (await response.json()) as { countries: { id: string }[] };
    return body.countries.some((entry) => entry.id === id);
  };
  expect(await listed()).toBe(true);

  await openAdmin(page, await createSuperadmin('p22-pays'));
  await page.goto(`/fr/admin/geography/${id}`);
  await page.getByRole('button', { name: 'Fermer ce pays' }).click();
  await confirmPlain(page);
  await expect(page.getByRole('button', { name: 'Ouvrir ce pays' })).toBeVisible();
  await expect(page.getByText('Changement enregistré.')).toBeVisible();
  expect(await listed()).toBe(false);

  await page.getByRole('button', { name: 'Ouvrir ce pays' }).click();
  await confirmPlain(page);
  await expect(page.getByRole('button', { name: 'Fermer ce pays' })).toBeVisible();
  expect(await listed()).toBe(true);
});
