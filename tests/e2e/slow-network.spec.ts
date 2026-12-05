import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import { archiveRestaurantsOf, createPayableRestaurant, type PayableRestaurant } from './helpers/payments';

// Connexion lente ou instable (prompt 27) : débit et délai réduits par le navigateur (protocole de Chromium), réponses
// retardées ou perdues. L'attente se voit, un échec propose de réessayer et aucune commande ne paraît sans effet.

const admin = adminClient();

/** Réseau mobile faible : 400 ms d'aller-retour, 50 Ko/s en réception, 25 Ko/s en envoi. */
const SLOW = { offline: false, latency: 400, downloadThroughput: 50 * 1024, uploadThroughput: 25 * 1024 };

let owner: TestAccount;
let restaurant: PayableRestaurant;
const ORIGINS: Record<string, { latitude: number; longitude: number }> = {
  mobile: { latitude: -55, longitude: 100 },
  desktop: { latitude: -57, longitude: 102 },
};
let origin: { latitude: number; longitude: number };

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(120_000);
  origin = ORIGINS[testInfo.project.name] ?? ORIGINS.mobile!;
  owner = await createAccount(`lent-${testInfo.project.name}`);
  // Nom propre à chaque processus de test : à deux en parallèle (intégration continue), chacun crée ses données.
  const label = `faible${testInfo.project.name}${randomBytes(3).toString('hex')}`;
  restaurant = await createPayableRestaurant(owner, label, { active: { expiresInDays: 30 } });
  expect((await admin.from('restaurants').update(origin).eq('id', restaurant.id)).error).toBeNull();
  const lunch = await admin.from('menu_categories').select('id').eq('restaurant_id', restaurant.id).eq('kind', 'lunch').single();
  expect(lunch.error).toBeNull();
  const hours = { start_time: '11:00', end_time: '15:00', is_active: true };
  expect((await admin.from('menu_categories').update(hours).eq('id', lunch.data?.id)).error).toBeNull();
});

test.afterAll(async () => {
  if (owner) await archiveRestaurantsOf(owner);
  await deleteCreatedAccounts().catch(() => undefined);
});

async function slowDown(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send('Network.enable');
  await session.send('Network.emulateNetworkConditions', SLOW);
}

test('réseau faible : l’accueil et la page d’un restaurant s’affichent et restent utilisables', async ({ page }) => {
  test.setTimeout(120_000);
  await slowDown(page);
  await page.goto('/fr', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Autour de moi' })).toBeEnabled({ timeout: 90_000 });

  await page.goto(`/fr/restaurants/${restaurant.slug}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: restaurant.name })).toBeVisible();
  await expect(page.getByRole('link', { name: /Écrire sur WhatsApp/ })).toBeVisible();
});

test('recherche lente : l’attente se voit ; réponse perdue : « Réessayer » donne les résultats', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(origin);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route('**/api/search?**', async (route) => {
    calls += 1;
    if (calls > 1) return route.continue();
    // Première réponse : longtemps attendue, puis perdue.
    await held;
    return route.abort('connectionreset');
  });

  await page.goto('/fr/search');
  await page.getByRole('button', { name: 'Autour de moi' }).click();
  await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);

  release();
  const retry = page.getByRole('button', { name: 'Réessayer' });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(page.getByRole('heading', { name: restaurant.name })).toBeVisible();
});

test('écran en retard après un appui : l’interrupteur attend le nouvel état avant d’accepter un autre appui', async ({ page }) => {
  await logIn(page, owner);
  await page.goto(`/fr/dashboard/restaurants/${restaurant.id}/menus`);
  const service = page.getByRole('switch', { name: 'Déjeuner : Service activé', exact: true });
  await expect(service).toBeEnabled();

  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let waiting = 0;
  // Le rechargement de l'écran (demande « RSC » en lecture) est retenu ; l'enregistrement, lui, passe.
  await page.route('**/menus**', async (route) => {
    const request = route.request();
    if (request.method() === 'GET' && request.headers()['rsc'] === '1') {
      waiting += 1;
      await held;
    }
    await route.continue();
  });

  const saved = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().includes('/menus'));
  await service.click();
  await saved;
  await expect.poll(() => waiting).toBeGreaterThan(0);
  // L'ancien état est encore affiché : la commande reste inactive.
  await expect(service).toHaveAttribute('aria-checked', 'true');
  await expect(service).toBeDisabled();

  release();
  await expect(service).toHaveAttribute('aria-checked', 'false');
  await expect(service).toBeEnabled();
});
