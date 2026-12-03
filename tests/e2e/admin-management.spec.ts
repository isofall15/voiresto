import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { APIRequestContext, Browser, Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import {
  archiveRestaurantsOf,
  createPayableRestaurant,
  enableSenegalPaymentMethods,
  eventFor,
  paymentByReference,
  sendWebhook,
  stateOf,
  type PayableRestaurant,
} from './helpers/payments';
import { totpCode } from './helpers/totp';

// Gestion par l'administration (prompt 21), sur le serveur de production et la vraie pile locale : qui ouvre chaque page,
// suspension qui retire AUSSITÔT le restaurant de la recherche et du site, réactivation, filtres, modération, menus,
// abonnements, remboursement (prestataire simulé), export CSV, statistiques et journal avec motif. Les règles de la base sont
// éprouvées à part (supabase/tests/database/35-admin-management.test.sql) ; les plafonds et refus, par les tests unitaires.
const db = adminClient();
const runId = Date.now().toString(36);
const owners: TestAccount[] = [];

test.beforeAll(async () => {
  await enableSenegalPaymentMethods();
});

test.afterEach(async () => {
  for (const account of owners.splice(0)) await archiveRestaurantsOf(account);
});

// Un compte dont un restaurant a un paiement ne se supprime pas (journal financier immuable) : l'erreur est attendue.
test.afterAll(async () => {
  await deleteCreatedAccounts().catch(() => undefined);
});

const NOT_FOUND = 'Page introuvable';
const SOME_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';
const PAGES = [
  '/fr/admin/restaurants',
  `/fr/admin/restaurants/${SOME_ID}`,
  `/fr/admin/restaurants/${SOME_ID}/menus`,
  '/fr/admin/moderation',
  '/fr/admin/subscriptions',
  `/fr/admin/subscriptions/${SOME_ID}`,
  '/fr/admin/payments',
  `/fr/admin/payments/${SOME_ID}`,
  '/fr/admin/stats',
];

async function createSuperadmin(label: string): Promise<TestAccount> {
  const account = await createAccount(label, { fullName: 'Mariama Ba' });
  expect((await db.from('user_roles').delete().eq('user_id', account.id)).error).toBeNull();
  expect((await db.from('user_roles').insert({ user_id: account.id, role: 'superadmin' })).error).toBeNull();
  return account;
}

/** Connexion jusqu'à l'espace d'administration : première configuration de la double authentification comprise. */
async function openAdmin(page: Page, account: TestAccount): Promise<void> {
  await logIn(page, account);
  await page.goto('/fr/admin');
  await expect(page).toHaveURL(/\/fr\/admin\/mfa$/);
  await page.getByRole('button', { name: 'Configurer l’application' }).click();
  await expect(page.getByRole('img', { name: /Code QR/ })).toBeVisible();
  const secret = (await page.locator('main code').innerText()).trim();
  await page.getByLabel('Code à six chiffres').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await expect(page).toHaveURL(/\/fr\/admin$/);
}

async function newOwner(label: string): Promise<TestAccount> {
  const account = await createAccount(label);
  owners.push(account);
  return account;
}

async function regionId(code: string): Promise<string> {
  const { data, error } = await db.from('administrative_regions').select('id').eq('code', code).single();
  expect(error, `unité ${code}`).toBeNull();
  return data!.id as string;
}

/** Restaurant payé et visible, placé à Dakar, avec une description. */
async function visibleRestaurant(label: string, extra: Record<string, unknown> = {}) {
  const owner = await newOwner(label);
  const unique = `${label}-${test.info().project.name}-${runId}`;
  const restaurant = await createPayableRestaurant(owner, unique, { active: { expiresInDays: 20 } });
  const updated = await db
    .from('restaurants')
    .update({
      region_id: await regionId('SN01'),
      department_id: await regionId('SN0101'),
      arrondissement_id: await regionId('SN010101'),
      ...extra,
    })
    .eq('id', restaurant.id);
  expect(updated.error).toBeNull();
  expect((await stateOf(restaurant.id)).restaurant.is_publicly_visible).toBe(true);
  return { owner, restaurant };
}

/** Le restaurant figure-t-il dans les résultats de la recherche publique (par son nom, dans son pays) ? */
async function inSearch(request: APIRequestContext, restaurant: PayableRestaurant): Promise<boolean> {
  const country = await db.from('countries').select('id').eq('iso2', 'SN').single();
  const response = await request.get(
    `/api/search?q=${encodeURIComponent(restaurant.name)}&country=${country.data!.id as string}`,
  );
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { results: Array<{ slug: string }> };
  return body.results.some((result) => result.slug === restaurant.slug);
}

/** Page publique vue par un visiteur sans session. */
async function publicPage(browser: Browser, slug: string): Promise<{ status: number; html: string }> {
  const context = await browser.newContext();
  const response = await context.request.get(`/fr/restaurants/${slug}`);
  const result = { status: response.status(), html: await response.text() };
  await context.close();
  return result;
}

async function auditOf(resourceId: string, action: string) {
  const { data, error } = await db
    .from('audit_logs')
    .select('action, actor_id, before_state, after_state')
    .eq('resource_id', resourceId)
    .eq('action', action);
  expect(error).toBeNull();
  return data ?? [];
}

/** Remplit la fenêtre d'une action : motif, puis seconde confirmation si elle est demandée. */
async function confirmWith(page: Page, options: { reason?: string; days?: string; double?: boolean }) {
  const dialog = page.getByRole('dialog');
  if (options.days) await dialog.getByLabel('Nombre de jours').fill(options.days);
  if (options.reason) await dialog.getByLabel('Motif').fill(options.reason);
  if (options.double) {
    await dialog.getByRole('button', { name: 'Continuer' }).click();
    await dialog.getByRole('button', { name: 'Oui, confirmer' }).click();
  } else {
    await dialog.getByRole('button', { name: 'Confirmer' }).click();
  }
}

async function expectClean(page: Page): Promise<void> {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    'pas de défilement horizontal',
  ).toBeLessThanOrEqual(0);
}

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

/** Cherche la carte d'un restaurant dans une file, de la dernière page (les plus récents) à la première. */
async function findInQueue(page: Page, kind: string, name: string): Promise<Locator> {
  await page.goto(`/fr/admin/moderation?kind=${kind}`);
  await expect(heading(page, 'Modération')).toBeVisible();
  const total = Number((await page.getByText(/à vérifier$/).first().innerText()).replace(/\D/g, ''));
  const card = page
    .getByRole('list', { name: 'File de modération' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });
  for (let current = Math.max(1, Math.ceil(total / 20)); current >= 1; current -= 1) {
    await page.goto(`/fr/admin/moderation?kind=${kind}&page=${current}`);
    await expect(heading(page, 'Modération')).toBeVisible();
    if ((await card.count()) > 0) return card.first();
  }
  throw new Error(`« ${name} » absent de la file ${kind}`);
}

test.describe('gestion par l’administration : accès', () => {
  test('visiteur, restaurateur et administrateur sans permission ne voient aucune page', async ({ page, browser }) => {
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/fr\/login(\?|$)/);
    }

    const owner = await createAccount('gest-resto');
    await logIn(page, owner);
    for (const path of PAGES) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: NOT_FOUND }), path).toBeVisible();
    }

    const bare = await createAccount('gest-sans', { role: 'admin' });
    const context = await browser.newContext();
    const other = await context.newPage();
    await openAdmin(other, bare);
    await expect(other.getByText('Aucune rubrique ne vous est ouverte.')).toBeVisible();
    for (const path of PAGES) {
      await other.goto(path);
      await expect(other.getByRole('heading', { name: NOT_FOUND }), path).toBeVisible();
    }
    await context.close();
  });

  test('avec la seule lecture des restaurants : la fiche s’ouvre sans aucune commande ni export', async ({ page }) => {
    const { restaurant } = await visibleRestaurant('lecture');
    const reader = await createAccount('gest-lecteur', { role: 'admin' });
    expect(
      (await db.from('user_permissions').insert({ user_id: reader.id, permission_code: 'restaurants:read_all' })).error,
    ).toBeNull();
    await openAdmin(page, reader);

    await page.goto('/fr/admin/restaurants');
    await expect(heading(page, 'Restaurants')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Exporter en CSV' })).toHaveCount(0);

    await page.goto(`/fr/admin/restaurants/${restaurant.id}`);
    await expect(heading(page, 'Fiche du restaurant')).toBeVisible();
    for (const label of ['Suspendre le restaurant', 'Désactiver le restaurant', 'Activer le restaurant']) {
      await expect(page.getByRole('button', { name: label })).toHaveCount(0);
    }
    await page.goto('/fr/admin/payments');
    await expect(page.getByRole('heading', { name: NOT_FOUND })).toBeVisible();
  });
});

test.describe('gestion par l’administration : actions', () => {
  test('filtres, suspension qui retire aussitôt le restaurant, réactivation et journal', async ({
    page,
    browser,
    request,
    clientIp,
  }) => {
    const { owner, restaurant } = await visibleRestaurant('statut');
    const chief = await createSuperadmin('gest-chef');
    await openAdmin(page, chief);

    expect(await inSearch(request, restaurant)).toBe(true);
    expect((await publicPage(browser, restaurant.slug)).status).toBe(200);

    // Filtres : nom, état, pays, région et date d'inscription.
    await page.goto('/fr/admin/restaurants');
    await expect(heading(page, 'Restaurants')).toBeVisible();
    await expectClean(page);
    await page.getByLabel('Nom du restaurant').fill(restaurant.name);
    await page.getByLabel('État').selectOption('active');
    await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
    await page.getByLabel('Région', { exact: true }).selectOption({ label: 'Dakar' });
    await page.getByLabel('Inscrit à partir du').fill(new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
    await page.getByRole('button', { name: 'Filtrer' }).click();
    await expect(page).toHaveURL(/status=active.*&s=1|s=1/);
    await expect(page.getByText('1 restaurant', { exact: true })).toBeVisible();
    // Le nom tapé ne va pas dans l'adresse.
    expect(page.url()).not.toContain('Paiement');

    // Un état qui ne correspond pas : la liste est vide.
    await page.getByLabel('État').selectOption('suspended');
    await page.getByRole('button', { name: 'Filtrer' }).click();
    await expect(page.getByText('Aucun restaurant ne correspond à ces critères.')).toBeVisible();

    await page.goto(`/fr/admin/restaurants/${restaurant.id}`);
    await expect(heading(page, 'Fiche du restaurant')).toBeVisible();
    await expectClean(page);

    // Sans motif, rien ne part.
    await page.getByRole('button', { name: 'Suspendre le restaurant' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Continuer' }).click();
    await expect(page.getByRole('dialog').getByText(/au moins 5 caractères/)).toBeVisible();
    // La requête envoyée est gardée : elle sera rejouée plus bas avec la session du restaurateur.
    const sent = page.waitForRequest(
      (candidate) => candidate.method() === 'POST' && candidate.headers()['next-action'] !== undefined,
    );
    await confirmWith(page, { reason: 'Photos trompeuses signalées', double: true });
    const captured = await sent;
    await expect(page.getByText('Restaurant suspendu.')).toBeVisible();

    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'suspended', is_publicly_visible: false },
    });
    expect(await inSearch(request, restaurant)).toBe(false);
    expect((await publicPage(browser, restaurant.slug)).status).toBe(404);
    const [trace] = await auditOf(restaurant.id, 'restaurant.suspend');
    expect(trace).toMatchObject({ actor_id: chief.id, after_state: { reason: 'Photos trompeuses signalées' } });
    expect(trace?.before_state).toMatchObject({ status: 'active' });

    // « exact » : « Désactiver le restaurant » contient aussi ces mots.
    await page.getByRole('button', { name: 'Activer le restaurant', exact: true }).click();
    await confirmWith(page, { reason: 'Photos remplacées' });
    await expect(page.getByText('Restaurant activé.')).toBeVisible();
    expect(await inSearch(request, restaurant)).toBe(true);
    expect((await publicPage(browser, restaurant.slug)).status).toBe(200);

    // Aucune action d'administration depuis un contexte de restaurateur : la même requête, avec SA session, est refusée.
    const context = await browser.newContext({ extraHTTPHeaders: { 'x-vercel-forwarded-for': clientIp } });
    const intruder = await context.newPage();
    await logIn(intruder, owner);
    // Refus comptés avant et après : l'heure du poste et celle de la base (Docker) peuvent différer.
    const refusals = async () => {
      const { count, error } = await db
        .from('audit_logs')
        .select('outcome', { count: 'exact', head: true })
        .eq('action', 'admin.restaurant_suspend')
        .eq('outcome', 'denied');
      expect(error).toBeNull();
      return count ?? 0;
    };
    const refusalsBefore = await refusals();
    const replayed = await intruder.request.post(captured.url(), {
      headers: {
        'next-action': captured.headers()['next-action'] ?? '',
        'content-type': captured.headers()['content-type'] ?? 'text/plain;charset=UTF-8',
      },
      data: JSON.stringify([{ restaurantId: restaurant.id, reason: 'Tentative du restaurateur' }]),
    });
    expect(await replayed.text()).toContain('FORBIDDEN');
    await context.close();
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'active', is_publicly_visible: true },
    });
    // Le refus est tracé. Comme pour toute action refusée avant la lecture de la saisie, la ligne ne désigne ni la
    // ressource ni l'auteur (enveloppe des actions, phase 9).
    expect(await refusals()).toBeGreaterThan(refusalsBefore);

    // Désactivation décidée par l'administration.
    await page.getByRole('button', { name: 'Désactiver le restaurant' }).click();
    await confirmWith(page, { reason: 'Établissement signalé fermé', double: true });
    await expect(page.getByText('Restaurant désactivé.')).toBeVisible();
    expect(await inSearch(request, restaurant)).toBe(false);
    expect(await auditOf(restaurant.id, 'restaurant.deactivate')).toHaveLength(1);
  });

  test('modération : approuver la fiche, rejeter description et photo, rattacher une localité', async ({
    page,
    browser,
  }) => {
    const description = `Description interdite ${test.info().project.name} ${runId}`;
    const { restaurant } = await visibleRestaurant('modere', {
      description,
      manual_locality: 'Keur Essai',
    });
    const picture = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#2a7f5e' } })
      .webp()
      .toBuffer();
    const path = `${restaurant.id}/${randomUUID()}.webp`;
    expect(
      (await db.storage.from('restaurant-photos').upload(path, picture, { contentType: 'image/webp' })).error,
    ).toBeNull();
    const photo = await db
      .from('restaurant_photos')
      .insert({
        restaurant_id: restaurant.id,
        storage_path: path,
        position: 0,
        is_primary: true,
        alt_text: 'Salle',
        content_type: 'image/webp',
        width: 800,
        height: 600,
        byte_size: picture.length,
      })
      .select('id')
      .single();
    expect(photo.error).toBeNull();
    expect((await publicPage(browser, restaurant.slug)).html).toContain(description);

    await openAdmin(page, await createSuperadmin('gest-moderateur'));

    const fiche = await findInQueue(page, 'restaurant', restaurant.name);
    await expectClean(page);
    await fiche.getByRole('button', { name: 'Approuver' }).click();
    await confirmWith(page, {});
    await expect
      .poll(async () => (await auditOf(restaurant.id, 'restaurant.approve')).length)
      .toBe(1);

    const text = await findInQueue(page, 'description', restaurant.name);
    await expect(text.getByText(description)).toBeVisible();
    await text.getByRole('button', { name: 'Rejeter' }).click();
    await confirmWith(page, { reason: 'Description hors sujet' });
    await expect.poll(async () => (await auditOf(restaurant.id, 'description.reject')).length).toBe(1);

    const image = await findInQueue(page, 'photo', restaurant.name);
    await image.getByRole('button', { name: 'Rejeter' }).click();
    await confirmWith(page, { reason: 'Photo floue et hors sujet' });
    await expect.poll(async () => (await auditOf(photo.data!.id as string, 'photo.reject')).length).toBe(1);

    const after = await publicPage(browser, restaurant.slug);
    expect(after.status).toBe(200);
    expect(after.html).not.toContain(description);
    expect(after.html).not.toContain(path);

    const locality = await findInQueue(page, 'manual_locality', restaurant.name);
    await expect(locality.getByText(/Keur Essai/)).toBeVisible();
    await locality.getByRole('button', { name: 'Rattacher à une zone officielle' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Région', { exact: true }).selectOption({ label: 'Dakar' });
    await dialog.getByLabel('Département', { exact: true }).selectOption({ label: 'Pikine' });
    await dialog.getByLabel('Motif').fill('Zone retrouvée dans le découpage officiel');
    await dialog.getByRole('button', { name: 'Confirmer' }).click();
    await expect.poll(async () => (await auditOf(restaurant.id, 'locality.attach')).length).toBe(1);
    const located = await db.from('restaurants').select('department_id').eq('id', restaurant.id).single();
    expect(located.data?.department_id).toBe(await regionId('SN0103'));
  });

  test('menus : un menu désactivé disparaît du public et revient quand on le rétablit', async ({ page, browser }) => {
    const { restaurant } = await visibleRestaurant('menus');
    const dish = `Plat interdit ${test.info().project.name} ${runId}`;
    const category = await db
      .from('menu_categories')
      .update({ start_time: '00:00', end_time: '23:59', is_active: true })
      .eq('restaurant_id', restaurant.id)
      .eq('kind', 'lunch')
      .select('id')
      .single();
    expect(category.error).toBeNull();
    const menu = await db
      .from('restaurant_menus')
      .insert({ restaurant_id: restaurant.id, category_id: category.data!.id, name: dish, position: 1 })
      .select('id')
      .single();
    expect(menu.error).toBeNull();
    expect((await publicPage(browser, restaurant.slug)).html).toContain(dish);

    await openAdmin(page, await createSuperadmin('gest-menus'));
    await page.goto(`/fr/admin/restaurants/${restaurant.id}/menus`);
    await expect(heading(page, 'Menus du restaurant')).toBeVisible();
    await expectClean(page);

    await page.getByRole('button', { name: 'Désactiver le menu' }).click();
    await confirmWith(page, { reason: 'Plat interdit par les règles', double: true });
    await expect(page.getByText('Désactivé.', { exact: true })).toBeVisible();
    expect((await publicPage(browser, restaurant.slug)).html).not.toContain(dish);
    expect(await auditOf(menu.data!.id as string, 'menu.block')).toHaveLength(1);

    await page.getByRole('button', { name: 'Rétablir le menu' }).click();
    await confirmWith(page, { reason: 'Erreur de notre part' });
    await expect(page.getByText('Rétabli.', { exact: true })).toBeVisible();
    expect((await publicPage(browser, restaurant.slug)).html).toContain(dish);
  });

  test('abonnement : prolonger puis suspendre, avec motif et journal', async ({ page, request }) => {
    const { restaurant } = await visibleRestaurant('abonne');
    const chief = await createSuperadmin('gest-abonnements');
    await openAdmin(page, chief);
    const row = await db.from('subscriptions').select('id, expires_at').eq('restaurant_id', restaurant.id).single();
    expect(row.error).toBeNull();
    const id = row.data!.id as string;

    await page.goto('/fr/admin/subscriptions');
    await expect(heading(page, 'Abonnements')).toBeVisible();
    await expectClean(page);
    await page.getByLabel('État').selectOption('active');
    await page.getByRole('button', { name: 'Filtrer' }).click();
    await expect(page).toHaveURL(/status=active/);

    await page.goto(`/fr/admin/subscriptions/${id}`);
    await expect(heading(page, 'Fiche de l’abonnement')).toBeVisible();
    await expectClean(page);
    await page.getByRole('button', { name: 'Prolonger' }).click();
    await confirmWith(page, { days: '10', reason: 'Geste commercial', double: true });
    await expect(page.getByText('Abonnement prolongé.')).toBeVisible();
    const extended = await db.from('subscriptions').select('expires_at').eq('id', id).single();
    const added =
      (Date.parse(extended.data!.expires_at as string) - Date.parse(row.data!.expires_at as string)) / 86_400_000;
    expect(Math.round(added)).toBe(10);

    await page.getByRole('button', { name: 'Suspendre l’abonnement' }).click();
    await confirmWith(page, { reason: 'Paiement contesté', double: true });
    await expect(page.getByText('Abonnement suspendu.')).toBeVisible();
    expect(await inSearch(request, restaurant)).toBe(false);
    for (const action of ['subscription.admin_extend', 'subscription.admin_suspend']) {
      expect(await auditOf(id, action), action).toHaveLength(1);
    }
  });

  test('paiement : recherche par référence, export CSV, remboursement avec double confirmation, statistiques', async ({
    page,
    browser,
    request,
    clientIp,
  }) => {
    // Le restaurateur paie avec le prestataire simulé, qui confirme par un événement signé.
    const owner = await newOwner('rembourse');
    const restaurant = await createPayableRestaurant(owner, `rembourse-${test.info().project.name}-${runId}`);
    const context = await browser.newContext({ extraHTTPHeaders: { 'x-vercel-forwarded-for': clientIp } });
    const shop = await context.newPage();
    await logIn(shop, owner);
    await shop.goto('/fr/dashboard/subscriptions');
    const card = shop.locator(`article[data-restaurant-id="${restaurant.id}"]`);
    await card.getByRole('button', { name: 'Payer' }).click();
    await card.getByRole('button', { name: 'Wave' }).click();
    await shop.waitForURL(/\/return\?ref=PAY-[0-9A-F]{20}$/);
    const reference = new URL(shop.url()).searchParams.get('ref')!;
    await context.close();
    expect((await sendWebhook(request, await eventFor(reference, 'payment.succeeded'))).status()).toBe(200);
    const payment = await paymentByReference(reference);

    await openAdmin(page, await createSuperadmin('gest-finance'));
    await page.goto('/fr/admin/payments');
    await expect(heading(page, 'Paiements')).toBeVisible();
    await expectClean(page);
    await page.getByLabel('Référence').fill(reference);
    await page.getByRole('button', { name: 'Filtrer' }).click();
    await expect(page).toHaveURL(/\/fr\/admin\/payments\?s=1$/);
    await expect(page.getByText('1 paiement', { exact: true })).toBeVisible();

    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exporter en CSV' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^voiresto-payments-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = readFileSync(await download.path(), 'utf8').trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(reference);
    expect(lines[1]).not.toContain(owner.email);

    await page.getByRole('link', { name: new RegExp(reference) }).click();
    await expect(heading(page, 'Fiche du paiement')).toBeVisible();
    await expectClean(page);
    await page.getByRole('button', { name: 'Rembourser' }).click();
    await confirmWith(page, { reason: 'Paiement débité deux fois', double: true });
    await expect(page.getByText('Demande de remboursement envoyée.')).toBeVisible();
    const refunds = await db.from('refunds').select('status, amount_minor, reason').eq('payment_id', payment.id);
    expect(refunds.data).toEqual([{ status: 'pending', amount_minor: 3000, reason: 'Paiement débité deux fois' }]);
    expect(await auditOf(payment.id, 'refund.request')).toHaveLength(1);
    // Une demande est en attente : aucune seconde demande n'est proposée.
    await page.reload();
    await expect(page.getByText('Un remboursement est déjà en cours.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Rembourser' })).toHaveCount(0);

    await page.goto('/fr/admin/stats');
    await expect(heading(page, 'Statistiques')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Revenus par mois et par devise' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Restaurants par pays' })).toContainText('Sénégal');
    await expectClean(page);
  });
});
