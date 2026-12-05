import type { APIResponse } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn } from '../e2e/helpers/accounts';
import { expect, test } from '../e2e/helpers/fixtures';

// En-têtes de cache (prompt 26) : ce qui est public et identique pour tous peut être gardé par le réseau ; ce qui dépend de la
// personne connectée n'est jamais gardé nulle part. Vrai serveur de production.

const cacheControl = (response: APIResponse) => response.headers()['cache-control'] ?? '';

/** Aucune réponse gardée, ni par le navigateur ni par un intermédiaire partagé. */
function expectNeverStored(response: APIResponse, what: string) {
  const value = cacheControl(response);
  expect(value, what).toContain('no-store');
  expect(value, what).not.toMatch(/public|s-maxage|immutable/);
}

test.afterAll(async () => {
  await deleteCreatedAccounts();
});

test('les fichiers statiques de l’application sont gardés un an', async ({ request }) => {
  const html = await (await request.get('/fr')).text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"\\ ]+?\.(?:js|css)/g) ?? [])];
  expect(assets.length).toBeGreaterThan(2);
  for (const asset of assets.slice(0, 4)) {
    const response = await request.get(asset);
    expect(response.status(), asset).toBe(200);
    expect(cacheControl(response), asset).toBe('public, max-age=31536000, immutable');
  }
});

test('les pages publiques et les données publiques peuvent être gardées par le réseau, sans cookie', async ({ request }) => {
  await request.get('/fr');
  const home = await request.get('/fr');
  expect(cacheControl(home)).toContain('s-maxage=');
  expect(home.headers()['set-cookie']).toBeUndefined();

  const search = await request.get('/api/search?lat=-45&lng=75');
  expect(search.status()).toBe(200);
  expect(cacheControl(search)).toBe('public, s-maxage=30, stale-while-revalidate=60');
  expect(search.headers()['set-cookie']).toBeUndefined();

  const countries = await request.get('/api/geography/countries?locale=fr');
  expect(countries.status()).toBe(200);
  expect(cacheControl(countries)).toBe('public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  expect(countries.headers()['set-cookie']).toBeUndefined();
});

test('visiteur : les adresses privées et les routes sensibles ne sont jamais gardées', async ({ request }) => {
  for (const path of ['/fr/dashboard', '/fr/dashboard/profile', '/fr/dashboard/subscriptions', '/fr/admin', '/fr/admin/users']) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    expectNeverStored(response, path);
  }
  expectNeverStored(await request.get('/api/cron/expire-subscriptions'), 'tâche planifiée sans secret');
  expectNeverStored(await request.post('/api/webhooks/payments/mock', { data: {} }), 'avis de paiement non signé');
});

test('personne connectée : ses pages ne sont jamais gardées, même après la déconnexion', async ({ page }) => {
  const account = await createAccount('cache');
  await logIn(page, account);

  for (const path of [
    '/fr/dashboard',
    '/fr/dashboard/profile',
    '/fr/dashboard/notifications',
    '/fr/dashboard/subscriptions',
    '/fr/dashboard/restaurants/new',
  ]) {
    const response = await page.request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    expectNeverStored(response, path);
    expect(cacheControl(response), path).toContain('private');
  }
  // Une page de connexion demandée avec une session valide renvoie vers l'espace personnel : jamais gardée non plus.
  expectNeverStored(await page.request.get('/fr/login', { maxRedirects: 0 }), 'connexion avec session');
  // Les pages publiques restent les mêmes pour tous : aucune donnée de la personne connectée n'y entre.
  const home = await page.request.get('/fr');
  expect(await home.text()).not.toContain(account.email);
});
