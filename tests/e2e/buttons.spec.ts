import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { BrowserContext, Page } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import {
  ageAttempt,
  archiveRestaurantsOf,
  createPayableRestaurant,
  enableSenegalPaymentMethods,
  type PayableRestaurant,
} from './helpers/payments';

// « Aucun bouton mort » (prompt 27). Sur chaque écran principal (public, connexion, espace restaurateur) :
//  1. la liste des boutons VISIBLES est comparée à la liste attendue : un nouveau bouton dont aucun résultat n'est vérifié fait
//     échouer le parcours ;
//  2. chaque bouton est cliqué et son RÉSULTAT vérifié (à l'écran ou en base) ;
//  3. chaque lien de l'écran répond (aucun lien mort) ; WhatsApp et appel sont des liens bien formés.
// L'espace d'administration a ses propres parcours d'actions (admin, admin-management, admin-platform).
// Les boutons de l'en-tête (menu du téléphone) sont vérifiés à part.

const admin = adminClient();
const runId = Date.now().toString(36);

/** Point isolé de l'océan, propre à chaque projet : la recherche « autour de moi » y trouve d'abord le restaurant d'essai. */
const ORIGINS: Record<string, { latitude: number; longitude: number }> = {
  mobile: { latitude: -61, longitude: 95 },
  desktop: { latitude: -63, longitude: 97 },
};

const accounts: TestAccount[] = [];

async function owner(label: string): Promise<TestAccount> {
  const account = await createAccount(`boutons-${label}`);
  accounts.push(account);
  return account;
}

async function addPhotos(restaurantId: string, count: number) {
  for (let position = 0; position < count; position += 1) {
    const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#2a7f5e' } }).webp().toBuffer();
    const thumbnail = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#d8bf7a' } }).webp().toBuffer();
    const paths = { storage_path: `${restaurantId}/${randomUUID()}.webp`, thumbnail_path: `${restaurantId}/${randomUUID()}.webp` };
    for (const [path, buffer] of [
      [paths.storage_path, photo],
      [paths.thumbnail_path, thumbnail],
    ] as const) {
      expect((await admin.storage.from('restaurant-photos').upload(path, buffer, { contentType: 'image/webp' })).error).toBeNull();
    }
    const row = await admin.from('restaurant_photos').insert({
      restaurant_id: restaurantId,
      ...paths,
      position,
      is_primary: position === 0,
      alt_text: 'Photo',
      content_type: 'image/webp',
      width: 800,
      height: 600,
      byte_size: photo.length,
    });
    expect(row.error).toBeNull();
  }
}

async function lunchCategory(restaurantId: string): Promise<string> {
  const lunch = await admin.from('menu_categories').select('id').eq('restaurant_id', restaurantId).eq('kind', 'lunch').single();
  expect(lunch.error).toBeNull();
  return lunch.data?.id as string;
}

/** Service du déjeuner actif avec deux plats : « Riz » puis « Mafé ». */
async function addLunch(restaurantId: string) {
  const category = await lunchCategory(restaurantId);
  const hours = { start_time: '11:00', end_time: '15:00', is_active: true };
  expect((await admin.from('menu_categories').update(hours).eq('id', category)).error).toBeNull();
  const dishes = ['Riz', 'Mafé'].map((name, index) => ({
    restaurant_id: restaurantId,
    category_id: category,
    name,
    position: index + 1,
  }));
  expect((await admin.from('restaurant_menus').insert(dishes)).error).toBeNull();
}

// ---------------------------------------------------------------------------------------------------------
// Outils : boutons visibles et liens
// ---------------------------------------------------------------------------------------------------------
const BUTTONS = 'button, [role="button"], input[type="submit"], input[type="button"], summary';

/** Noms des boutons visibles hors de l'en-tête, dans l'ordre de la page ; « [désactivé] » est précisé. */
function visibleButtons(page: Page): Promise<string[]> {
  return page.evaluate(
    (selector) =>
      [...document.querySelectorAll<HTMLElement>(selector)]
        .filter((element) => !element.closest('header') && element.getClientRects().length > 0)
        .filter((element) => getComputedStyle(element).visibility !== 'hidden')
        .map((element) => {
          const name = element.getAttribute('aria-label') || element.innerText || element.getAttribute('value') || '';
          const state = (element as HTMLButtonElement).disabled ? ' [désactivé]' : '';
          return `${name.trim().replace(/\s+/g, ' ')}${state}`;
        }),
    BUTTONS,
  );
}

/** Attend que l'écran montre EXACTEMENT ces boutons (hydratation comprise). */
async function expectButtons(page: Page, expected: string[], ignore: string[] = []) {
  await expect
    .poll(async () => (await visibleButtons(page)).filter((name) => !ignore.includes(name)), { message: page.url() })
    .toEqual(expected);
}

/** Bouton ou interrupteur (« role=switch ») portant exactement ce nom. */
const button = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).or(page.getByRole('switch', { name, exact: true }));

/** Chaque lien de la page mène quelque part : adresse interne ou image qui répond, WhatsApp et appel bien formés. */
async function expectLinksAlive(page: Page) {
  const hrefs = await page.locator('a[href]').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
  expect(hrefs.length, page.url()).toBeGreaterThan(0);
  for (const href of new Set(hrefs)) {
    if (href.startsWith('https://wa.me/')) expect(href).toMatch(/^https:\/\/wa\.me\/\d{7,15}$/);
    else if (href.startsWith('tel:')) expect(href).toMatch(/^tel:\+\d{7,15}$/);
    else if (href.startsWith('#')) await expect(page.locator(`[id="${href.slice(1)}"]`)).toHaveCount(1);
    else {
      expect(href, `lien inattendu sur ${page.url()}`).toMatch(/^(\/(?!\/)|http:\/\/127\.0\.0\.1:)/);
      const response = await page.request.get(href);
      expect(response.status(), `${href} (depuis ${page.url()})`).toBe(200);
    }
  }
}

async function grantPosition(context: BrowserContext, point: { latitude: number; longitude: number }) {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(point);
}

/** Le bouton « Afficher le mot de passe » d'un champ montre la saisie, puis « Masquer le mot de passe » la cache. */
async function expectPasswordToggle(page: Page, fieldId: string) {
  const field = page.locator(`#${fieldId}`);
  const wrapper = field.locator('xpath=..');
  await field.fill('essai-visible');
  await expect(field).toHaveAttribute('type', 'password');
  await wrapper.getByRole('button', { name: 'Afficher le mot de passe' }).click();
  await expect(field).toHaveAttribute('type', 'text');
  await wrapper.getByRole('button', { name: 'Masquer le mot de passe' }).click();
  await expect(field).toHaveAttribute('type', 'password');
}

const invalidFields = (page: Page) => page.locator('main [aria-invalid="true"]');

// ---------------------------------------------------------------------------------------------------------
// Restaurant public partagé par les écrans publics
// ---------------------------------------------------------------------------------------------------------
let shown: PayableRestaurant;
let origin: { latitude: number; longitude: number };
let publicName: string;

test.describe.configure({ mode: 'default' });

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(120_000);
  await enableSenegalPaymentMethods();
  origin = ORIGINS[testInfo.project.name] ?? ORIGINS.mobile!;
  const publicOwner = await owner(`public-${testInfo.project.name}`);
  shown = await createPayableRestaurant(publicOwner, `bouton${testInfo.project.name}`, { active: { expiresInDays: 20 } });
  publicName = `Boutons ${testInfo.project.name} ${runId}`;
  const placed = await admin.from('restaurants').update({ ...origin, name: publicName }).eq('id', shown.id);
  expect(placed.error).toBeNull();
  await addPhotos(shown.id, 2);
  await addLunch(shown.id);
});

test.afterAll(async () => {
  for (const account of accounts) await archiveRestaurantsOf(account);
  accounts.length = 0;
  // Un compte dont un restaurant a un paiement ne se supprime pas (journal financier) : l'erreur est attendue.
  await deleteCreatedAccounts().catch(() => undefined);
});

// ---------------------------------------------------------------------------------------------------------
// Écrans publics
// ---------------------------------------------------------------------------------------------------------
test('en-tête : le menu du téléphone s’ouvre ; sur ordinateur les liens sont déjà affichés', async ({ page, isMobile }) => {
  await page.goto('/fr');
  const header = page.getByRole('banner');
  const summary = header.locator('summary');
  const menu = header.getByRole('navigation', { name: 'Navigation du menu' });
  if (isMobile) {
    await expect(menu).toBeHidden();
    await summary.click();
    for (const name of ['Accueil', 'Recherche', 'Espace professionnel']) {
      await expect(menu.getByRole('link', { name })).toBeVisible();
    }
    await summary.click();
    await expect(menu).toBeHidden();
  } else {
    await expect(summary).toBeHidden();
    const nav = header.getByRole('navigation', { name: 'Navigation principale' });
    await expect(nav.getByRole('link', { name: 'Recherche' })).toBeVisible();
  }
});

test('accueil : « Autour de moi » montre les restaurants proches, « Rechercher » ouvre la recherche', async ({ page, context }) => {
  await grantPosition(context, origin);
  await page.goto('/fr');
  await expectButtons(page, ['Autour de moi', 'Rechercher']);
  await expectLinksAlive(page);

  await button(page, 'Autour de moi').click();
  await expect(page.getByRole('heading', { name: publicName })).toBeVisible();

  await page.goto('/fr');
  // Champ vide : le navigateur le signale et reste sur l'accueil ; rempli : la recherche s'ouvre avec le nom.
  await button(page, 'Rechercher').click();
  await expect(page.locator('#home-search-name:invalid')).toBeFocused();
  await expect(page).toHaveURL(/\/fr$/);
  await page.locator('#home-search-name').fill('Boutons');
  await button(page, 'Rechercher').click();
  await expect(page).toHaveURL(/\/fr\/search\?q=Boutons$/);
});

test('recherche : chaque bouton produit son résultat (position accordée)', async ({ page, context }) => {
  await grantPosition(context, origin);
  await page.goto('/fr/search');
  await expect(page.getByLabel('Pays', { exact: true })).toBeEnabled();
  await expectButtons(page, ['Autour de moi', 'Rechercher']);

  await button(page, 'Rechercher').click();
  await expect(page.getByText('Choisissez un pays ou écrivez un nom.')).toBeVisible();

  await button(page, 'Autour de moi').click();
  await expect(page.getByRole('heading', { name: publicName })).toBeVisible();
  // « Voir plus » dépend du nombre de restaurants visibles dans toute la base : il est éprouvé par search.spec.ts.
  await expectButtons(page, ['Actualiser ma position', 'Rechercher'], ['Voir plus']);
  await expectLinksAlive(page);

  // « Actualiser ma position » relit la position : déplacé, le visiteur reçoit les résultats de son nouvel emplacement.
  await context.setGeolocation({ latitude: origin.latitude + 0.01, longitude: origin.longitude });
  const moved = String(Math.round((origin.latitude + 0.01) * 1000) / 1000);
  const refreshed = page.waitForResponse((response) => response.url().includes(`lat=${moved}&`) && response.ok());
  await button(page, 'Actualiser ma position').click();
  await refreshed;

  await page.reload();
  await expect(page.getByRole('heading', { name: publicName })).toBeVisible();
  await expectButtons(page, ['Actualiser ma position', 'Oublier ma position', 'Rechercher'], ['Voir plus']);
  await button(page, 'Oublier ma position').click();
  await expect(page.getByRole('article')).toHaveCount(0);
  await expectButtons(page, ['Autour de moi', 'Rechercher']);

  await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
  await page.getByLabel('Nom du restaurant').fill(publicName);
  await button(page, 'Rechercher').click();
  await expect(page.getByRole('heading', { name: publicName })).toBeVisible();
});

test('recherche : après un refus de position, « Utiliser ma connexion » répond aussi', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (_ok: unknown, ko: (error: { code: number }) => void) => setTimeout(() => ko({ code: 1 }), 0) },
    });
  });
  await page.goto('/fr/search');
  await expect(button(page, 'Autour de moi')).toBeEnabled();
  await button(page, 'Autour de moi').click();
  await expect(page.getByText('Vous avez refusé la position.')).toBeVisible();
  await expectButtons(page, ['Réessayer', 'Utiliser ma connexion', 'Rechercher']);

  // « Réessayer » redemande la position : refusée de nouveau, le message reste et la suite reste possible.
  await button(page, 'Réessayer').click();
  await expect(page.getByText('Vous avez refusé la position.')).toBeVisible();

  await button(page, 'Utiliser ma connexion').click();
  await expect(page.getByText('Position approximative indisponible. Cherchez par zone.')).toBeVisible();
});

test('restaurant et menus : aucun bouton, tous les liens répondent', async ({ page }) => {
  for (const path of [`/fr/restaurants/${shown.slug}`, `/fr/restaurants/${shown.slug}/menus`]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectButtons(page, []);
    await expect(page.getByRole('link', { name: /Écrire sur WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/221771234567');
    await expectLinksAlive(page);
  }
});

test('connexion : afficher le mot de passe et « Se connecter » sur un formulaire vide', async ({ page }) => {
  await page.goto('/fr/login');
  await expectButtons(page, ['Afficher le mot de passe', 'Se connecter']);
  await expectLinksAlive(page);
  await expectPasswordToggle(page, 'login-password');

  await page.locator('#login-password').fill('');
  await button(page, 'Se connecter').click();
  await expect(invalidFields(page).first()).toBeVisible();
  await expect(page).toHaveURL(/\/fr\/login$/);
});

test('inscription : les deux champs de mot de passe et « Créer mon compte »', async ({ page }) => {
  await page.goto('/fr/signup');
  await expectButtons(page, ['Afficher le mot de passe', 'Afficher le mot de passe', 'Créer mon compte']);
  await expectLinksAlive(page);
  await expectPasswordToggle(page, 'signup-password');
  await expectPasswordToggle(page, 'signup-confirm-password');

  await button(page, 'Créer mon compte').click();
  await expect(invalidFields(page).first()).toBeVisible();
  await expect(page).toHaveURL(/\/fr\/signup$/);
});

test('mot de passe oublié : « Recevoir le code » sur un formulaire vide', async ({ page }) => {
  await page.goto('/fr/forgot-password');
  await expectButtons(page, ['Recevoir le code']);
  await expectLinksAlive(page);
  await button(page, 'Recevoir le code').click();
  await expect(invalidFields(page).first()).toBeVisible();
});

test('vérification, réinitialisation et page introuvable sans demande : aucun bouton, un lien pour repartir', async ({ page }) => {
  for (const path of ['/fr/verify-email', '/fr/reset-password', '/fr/adresse-inconnue']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectButtons(page, []);
    await expectLinksAlive(page);
  }
});

test('page hors connexion : « Réessayer » recharge la page', async ({ page }) => {
  await page.goto('/fr/offline');
  await expectButtons(page, ['Réessayer']);
  await Promise.all([page.waitForEvent('load'), button(page, 'Réessayer').click()]);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

// ---------------------------------------------------------------------------------------------------------
// Réseau lent : l'écran est affiché AVANT que le programme soit chargé (reproduit en le coupant)
// ---------------------------------------------------------------------------------------------------------

/**
 * Boutons qui paraissent utilisables mais ne feraient rien (ou pas la bonne chose) tant que le programme n'est pas chargé.
 * Fonctionnent sans lui : un menu natif (« summary ») et l'envoi d'un formulaire qui a sa propre adresse.
 */
function deadBeforeLoad(page: Page): Promise<string[]> {
  return page.evaluate(
    (selector) =>
      [...document.querySelectorAll<HTMLButtonElement>(selector)]
        .filter((element) => !element.closest('header') && element.getClientRects().length > 0)
        .filter((element) => !element.disabled && element.tagName !== 'SUMMARY')
        .filter((element) => {
          const form = element.type === 'submit' ? element.form : null;
          return !(form?.hasAttribute('action') || form?.getAttribute('method') === 'get');
        })
        .map((element) => (element.getAttribute('aria-label') || element.innerText).trim().replace(/\s+/g, ' ')),
    BUTTONS,
  );
}

test('réseau lent : avant le chargement du programme, aucun bouton utilisable ne reste sans effet', async ({ page, browser }) => {
  const account = await owner('lent');
  const restaurant = await createPayableRestaurant(account, 'lent', { active: { expiresInDays: 5 } });
  await addPhotos(restaurant.id, 2);
  await addLunch(restaurant.id);
  const notice = await admin
    .from('notifications')
    .insert({ user_id: account.id, restaurant_id: restaurant.id, type: 'subscription_expiring', payload: { days: 3 } });
  expect(notice.error).toBeNull();
  await logIn(page, account);

  const visitor = await browser.newContext({ javaScriptEnabled: false });
  const context = await browser.newContext({ javaScriptEnabled: false, storageState: await page.context().storageState() });
  const base = `/fr/dashboard/restaurants/${restaurant.id}`;
  const dead: Record<string, string[]> = {};
  const look = async (from: BrowserContext, paths: string[]) => {
    const still = await from.newPage();
    for (const path of paths) {
      await still.goto(path);
      await expect(still.getByRole('heading', { level: 1 })).toBeVisible();
      const found = await deadBeforeLoad(still);
      if (found.length > 0) dead[path.replace(restaurant.id, ':id')] = found;
    }
    await from.close();
  };
  await look(visitor, ['/fr', '/fr/search', '/fr/offline', '/fr/login', '/fr/signup', '/fr/forgot-password']);
  await look(context, [
    '/fr/dashboard',
    '/fr/dashboard/restaurants/new',
    base,
    `${base}/edit`,
    `${base}/menus`,
    `${base}/menus/new`,
    '/fr/dashboard/subscriptions',
    '/fr/dashboard/notifications',
    '/fr/dashboard/profile',
  ]);
  expect(dead).toEqual({});
});

// ---------------------------------------------------------------------------------------------------------
// Espace restaurateur
// ---------------------------------------------------------------------------------------------------------
test('tableau de bord : tous les liens répondent, « Se déconnecter » ferme la session', async ({ page }) => {
  const account = await owner('tableau');
  await createPayableRestaurant(account, 'tableau');
  await logIn(page, account);
  await expectButtons(page, ['Se déconnecter']);
  await expectLinksAlive(page);

  await button(page, 'Se déconnecter').click();
  await expect(page).toHaveURL(/\/fr\/login/);
  await page.goto('/fr/dashboard');
  await expect(page).toHaveURL(/\/fr\/login/);
});

test('nouveau restaurant : « Suivant » vide signale les champs à remplir', async ({ page }) => {
  await logIn(page, await owner('nouveau'));
  await page.goto('/fr/dashboard/restaurants/new');
  await expectButtons(page, ['Suivant']);
  await expectLinksAlive(page);
  await button(page, 'Suivant').click();
  await expect(invalidFields(page).first()).toBeVisible();
});

test('modification : chaque étape s’ouvre par son bouton, « Suivant » avance', async ({ page }) => {
  const account = await owner('modifier');
  const restaurant = await createPayableRestaurant(account, 'modifier');
  await logIn(page, account);
  await page.goto(`/fr/dashboard/restaurants/${restaurant.id}/edit`);
  await expectButtons(page, ['Votre restaurant', 'Contact', 'Lieu', 'Position GPS', 'Suivant']);
  await expectLinksAlive(page);

  const progress = (step: number) => page.getByText(`Étape ${step} sur 4`);
  await expect(progress(1)).toBeVisible();
  await button(page, 'Suivant').click();
  await expect(progress(2)).toBeVisible();
  for (const [name, step] of [
    ['Position GPS', 4],
    ['Lieu', 3],
    ['Contact', 2],
    ['Votre restaurant', 1],
  ] as const) {
    await button(page, name).click();
    await expect(progress(step)).toBeVisible();
  }
});

test('fiche : photos (ajout, principale, ordre, suppression) et archivage, confirmations comprises', async ({ page }) => {
  const account = await owner('fiche');
  const restaurant = await createPayableRestaurant(account, 'fiche');
  await addPhotos(restaurant.id, 2);
  await logIn(page, account);
  await page.goto(`/fr/dashboard/restaurants/${restaurant.id}`);

  const photos = async () =>
    (await admin.from('restaurant_photos').select('id, is_primary').eq('restaurant_id', restaurant.id).order('position')).data ?? [];
  const [first, second] = (await photos()).map((photo) => photo.id as string);
  const order = async () => (await photos()).map((photo) => photo.id);
  const card = (id: string | undefined) => page.locator(`[data-photo-id="${id}"]`);

  await expectButtons(page, [
    'Ajouter des photos',
    'Avancer la photo [désactivé]',
    'Reculer la photo',
    'Supprimer',
    'Choisir comme principale',
    'Avancer la photo',
    'Reculer la photo [désactivé]',
    'Supprimer',
    'Archiver',
  ]);
  await expectLinksAlive(page);

  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Ajouter des photos').click();
  expect((await chooser).isMultiple()).toBe(true);

  await card(second).getByRole('button', { name: 'Choisir comme principale' }).click();
  await expect.poll(async () => (await photos()).find((photo) => photo.id === second)?.is_primary).toBe(true);

  await expect(card(first).getByRole('button', { name: 'Reculer la photo' })).toBeEnabled();
  await card(first).getByRole('button', { name: 'Reculer la photo' }).click();
  await expect.poll(order).toEqual([second, first]);
  await expect(card(first).getByRole('button', { name: 'Avancer la photo' })).toBeEnabled();
  await card(first).getByRole('button', { name: 'Avancer la photo' }).click();
  await expect.poll(order).toEqual([first, second]);

  // Suppression : la fenêtre se ferme sans rien faire, puis confirme.
  const dialog = page.getByRole('dialog');
  await expect(card(first).getByRole('button', { name: 'Supprimer' })).toBeEnabled();
  for (const way of ['Fermer', 'Non, garder']) {
    await card(first).getByRole('button', { name: 'Supprimer' }).click();
    await dialog.getByRole('button', { name: way }).click();
    await expect(dialog).toBeHidden();
  }
  expect(await order()).toEqual([first, second]);
  await card(first).getByRole('button', { name: 'Supprimer' }).click();
  await dialog.getByRole('button', { name: 'Oui, supprimer' }).click();
  await expect.poll(order).toEqual([second]);
  await expect(card(first)).toHaveCount(0);

  const status = async () => (await admin.from('restaurants').select('status').eq('id', restaurant.id).single()).data?.status;
  for (const way of ['Fermer', 'Non, garder']) {
    await button(page, 'Archiver').click();
    await dialog.getByRole('button', { name: way }).click();
    await expect(dialog).toBeHidden();
  }
  expect(await status()).toBe('pending_payment');
  await button(page, 'Archiver').click();
  await dialog.getByRole('button', { name: 'Oui, archiver' }).click();
  await expect.poll(status).toBe('archived');
  // La fiche archivée n'a plus de commande.
  await expectButtons(page, []);
});

test('menus : service, horaires, affichage, ordre et suppression', async ({ page }) => {
  const account = await owner('menus');
  const restaurant = await createPayableRestaurant(account, 'menus');
  await addLunch(restaurant.id);
  const category = await lunchCategory(restaurant.id);
  await logIn(page, account);
  await page.goto(`/fr/dashboard/restaurants/${restaurant.id}/menus`);

  const closed = (name: string) => [`${name} : Service activé [désactivé]`, 'Enregistrer les horaires [désactivé]'];
  const dish = (name: string, first: boolean, last: boolean) => [
    `${name} : Menu affiché`,
    `${name} : Monter${first ? ' [désactivé]' : ''}`,
    `${name} : Descendre${last ? ' [désactivé]' : ''}`,
    `${name} : Supprimer`,
  ];
  await expectButtons(page, [
    ...closed('Petit déjeuner'),
    'Déjeuner : Service activé',
    'Enregistrer les horaires [désactivé]',
    ...dish('Riz', true, false),
    ...dish('Mafé', false, true),
    ...closed('Goûter'),
    ...closed('Dîner'),
  ]);
  await expectLinksAlive(page);

  const service = async () =>
    (await admin.from('menu_categories').select('is_active, end_time').eq('id', category).single()).data;
  const dishes = async () =>
    (await admin.from('restaurant_menus').select('name, is_active').eq('category_id', category).order('position')).data ?? [];
  const names = async () => (await dishes()).map((row) => row.name);

  await button(page, 'Déjeuner : Service activé').click();
  await expect.poll(async () => (await service())?.is_active).toBe(false);
  await expect(button(page, 'Déjeuner : Service activé')).toBeEnabled();
  await button(page, 'Déjeuner : Service activé').click();
  await expect.poll(async () => (await service())?.is_active).toBe(true);

  // Une heure changée rend « Enregistrer les horaires » utilisable : 15 h devient 16 h.
  const lunch = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Déjeuner', exact: true }) });
  await lunch.getByRole('combobox').nth(2).selectOption('16');
  const save = lunch.getByRole('button', { name: 'Enregistrer les horaires' });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText('Horaires enregistrés.')).toBeVisible();
  expect((await service())?.end_time).toMatch(/^16:00/);

  await expect(button(page, 'Riz : Menu affiché')).toBeEnabled();
  await button(page, 'Riz : Menu affiché').click();
  await expect.poll(async () => (await dishes()).find((row) => row.name === 'Riz')?.is_active).toBe(false);

  await expect(button(page, 'Riz : Descendre')).toBeEnabled();
  await button(page, 'Riz : Descendre').click();
  await expect.poll(names).toEqual(['Mafé', 'Riz']);
  await expect(button(page, 'Riz : Monter')).toBeEnabled();
  await button(page, 'Riz : Monter').click();
  await expect.poll(names).toEqual(['Riz', 'Mafé']);

  const dialog = page.getByRole('dialog');
  await expect(button(page, 'Mafé : Supprimer')).toBeEnabled();
  for (const way of ['Fermer', 'Non, garder']) {
    await button(page, 'Mafé : Supprimer').click();
    await dialog.getByRole('button', { name: way }).click();
    await expect(dialog).toBeHidden();
  }
  await button(page, 'Mafé : Supprimer').click();
  await dialog.getByRole('button', { name: 'Oui, supprimer' }).click();
  await expect.poll(names).toEqual(['Riz']);
});

test('formulaire d’un menu : service, photo, affichage et « Enregistrer » (ajout puis modification)', async ({ page }) => {
  const account = await owner('plat');
  const restaurant = await createPayableRestaurant(account, 'plat');
  await logIn(page, account);
  const base = `/fr/dashboard/restaurants/${restaurant.id}/menus`;
  await page.goto(`${base}/new`);
  await expectButtons(page, ['Choisir une photo', 'Menu affiché : Affiché', 'Enregistrer']);
  await expectLinksAlive(page);

  await button(page, 'Enregistrer').click();
  await expect(invalidFields(page).first()).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${base}/new$`));

  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Choisir une photo').click();
  expect((await chooser).isMultiple()).toBe(false);

  await button(page, 'Menu affiché : Affiché').click();
  await expect(button(page, 'Menu affiché : Désactivé')).toBeVisible();
  await page.getByLabel('Nom du menu').fill('Yassa');
  await button(page, 'Enregistrer').click();
  await expect(page).toHaveURL(new RegExp(`${base}$`));
  const written = await admin.from('restaurant_menus').select('id, is_active').eq('restaurant_id', restaurant.id).eq('name', 'Yassa').single();
  expect(written.data?.is_active).toBe(false);

  await page.goto(`${base}/${written.data?.id}/edit`);
  await expectButtons(page, ['Choisir une photo', 'Menu affiché : Désactivé', 'Enregistrer']);
  await button(page, 'Menu affiché : Désactivé').click();
  await button(page, 'Enregistrer').click();
  await expect(page).toHaveURL(new RegExp(`${base}$`));
  await expect
    .poll(async () => (await admin.from('restaurant_menus').select('is_active').eq('id', written.data?.id).single()).data?.is_active)
    .toBe(true);
});

test('abonnements : « Renouveler » puis chacun des trois moyens de paiement', async ({ page }) => {
  const account = await owner('abonnement');
  const restaurant = await createPayableRestaurant(account, 'abonnement', { active: { expiresInDays: 5 } });
  await logIn(page, account);

  for (const method of ['Wave', 'Orange Money', 'Carte bancaire']) {
    await page.goto('/fr/dashboard/subscriptions');
    await expectButtons(page, ['Renouveler']);
    await button(page, 'Renouveler').click();
    await expectButtons(page, ['Renouveler', 'Wave', 'Orange Money', 'Carte bancaire']);
    await button(page, method).click();
    await page.waitForURL(/\/fr\/dashboard\/subscriptions\/return\?ref=PAY-[0-9A-F]{20}$/);
    const reference = new URL(page.url()).searchParams.get('ref')!;
    const payment = await admin.from('payments').select('status').eq('internal_reference', reference).single();
    expect(payment.data?.status, method).toBe('pending');
    await expectLinksAlive(page);
    // La tentative est vieillie : elle ne bloque plus la suivante.
    await ageAttempt(reference, 60);
  }
  expect(restaurant.id).toBeTruthy();
});

test('notifications : « Marquer comme lue » puis « Tout marquer comme lu »', async ({ page }) => {
  const account = await owner('cloche');
  const restaurant = await createPayableRestaurant(account, 'cloche');
  const written = await admin.from('notifications').insert(
    [7, 3, 1].map((days) => ({
      user_id: account.id,
      restaurant_id: restaurant.id,
      type: 'subscription_expiring',
      payload: { days },
    })),
  );
  expect(written.error).toBeNull();
  const unread = async () =>
    (await admin.from('notifications').select('id').eq('user_id', account.id).is('read_at', null)).data?.length;

  await logIn(page, account);
  await page.goto('/fr/dashboard/notifications');
  await expectButtons(page, ['Tout marquer comme lu', 'Marquer comme lue', 'Marquer comme lue', 'Marquer comme lue']);
  await expectLinksAlive(page);

  await button(page, 'Marquer comme lue').first().click();
  await expect.poll(unread).toBe(2);
  await expectButtons(page, ['Tout marquer comme lu', 'Marquer comme lue', 'Marquer comme lue']);

  await button(page, 'Tout marquer comme lu').click();
  await expect.poll(unread).toBe(0);
  await expectButtons(page, []);
});

test('mon profil : « Enregistrer », les trois mots de passe et « Changer mon mot de passe »', async ({ page }) => {
  await logIn(page, await owner('profil'));
  await page.goto('/fr/dashboard/profile');
  await expectButtons(page, [
    'Enregistrer',
    'Afficher le mot de passe',
    'Afficher le mot de passe',
    'Afficher le mot de passe',
    'Changer mon mot de passe',
  ]);
  await expectLinksAlive(page);

  await button(page, 'Enregistrer').click();
  await expect(page.getByText('Vos informations sont enregistrées.')).toBeVisible();

  const fields = await page.locator('main input[type="password"]').evaluateAll((inputs) => inputs.map((input) => input.id));
  expect(fields).toHaveLength(3);
  for (const id of fields) await expectPasswordToggle(page, id);

  for (const id of fields) await page.locator(`#${id}`).fill('');
  await button(page, 'Changer mon mot de passe').click();
  await expect(invalidFields(page).first()).toBeVisible();
});
