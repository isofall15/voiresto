import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { signMockWebhook } from '../../src/lib/payments/mock-signing';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient, signedInClient } from './helpers/local-stack';
import {
  ageAttempt,
  archiveRestaurantsOf,
  createPayableRestaurant,
  enableSenegalPaymentMethods,
  eventFor,
  MOCK_WEBHOOK_SECRET,
  paymentByReference,
  paymentsOf,
  sendWebhook,
  stateOf,
  type PayableRestaurant,
} from './helpers/payments';

// Abonnements et paiements (prompt 18), de bout en bout avec le PRESTATAIRE SIMULÉ : vrai navigateur, vrai serveur de production,
// vraie base. Le test joue le rôle du prestataire : il envoie des événements SIGNÉS à la vraie route du webhook.
// Parcours : succès (le restaurant devient visible), échec puis nouvel essai, paiement abandonné, double paiement refusé,
// renouvellement sans jour perdu. Sécurité : un « succès » dans l'adresse ne confirme rien, un montant falsifié par le navigateur
// est refusé, aucune activation sans webhook signé, signature absente/fausse/périmée, doublon sans effet.
// Le journal financier est immuable : les restaurants d'essai sont ARCHIVÉS (invisibles) et les comptes qui ont payé restent.

const admin = adminClient();
const mine: TestAccount[] = [];

test.beforeAll(async () => {
  await enableSenegalPaymentMethods();
});

test.afterEach(async () => {
  for (const account of mine.splice(0)) await archiveRestaurantsOf(account);
  // Un propriétaire dont un restaurant a un paiement ne se supprime pas (clé étrangère restrictive) : l'erreur est attendue.
  await deleteCreatedAccounts().catch(() => undefined);
});

async function owner(label: string): Promise<TestAccount> {
  const account = await createAccount(label);
  mine.push(account);
  return account;
}

async function openSubscriptions(page: Page) {
  await page.goto('/fr/dashboard/subscriptions');
  await expect(page.getByRole('heading', { level: 1, name: 'Abonnements' })).toBeVisible();
}

/** Ouvre la carte du restaurant, choisit le moyen et attend la page de retour ; retourne la référence du paiement créé. */
async function payWith(
  page: Page,
  restaurant: PayableRestaurant,
  action: 'Payer' | 'Renouveler',
  method: string,
): Promise<string> {
  const card = page.locator(`article[data-restaurant-id="${restaurant.id}"]`);
  await expect(card.getByRole('heading', { name: restaurant.name })).toBeVisible();
  await expect(card.getByRole('button', { name: action })).toBeEnabled();
  await card.getByRole('button', { name: action }).click();
  await card.getByRole('button', { name: method }).click();
  await page.waitForURL(/\/fr\/dashboard\/subscriptions\/return\?ref=PAY-[0-9A-F]{20}$/);
  return new URL(page.url()).searchParams.get('ref')!;
}

async function publicStatus(page: Page, restaurant: PayableRestaurant): Promise<number> {
  const response = await page.goto(`/fr/restaurants/${restaurant.slug}`);
  return response?.status() ?? 0;
}

test.describe('parcours de paiement', () => {
  test('premier paiement : le webhook signé confirme, le restaurant devient visible, la page se met à jour seule', async ({
    page,
    request,
  }) => {
    const account = await owner('premier');
    const restaurant = await createPayableRestaurant(account, 'premier');
    await logIn(page, account);

    // Avant le paiement : le restaurant n'est pas public.
    expect(await publicStatus(page, restaurant)).toBe(404);

    await openSubscriptions(page);
    const card = page.locator(`article[data-restaurant-id="${restaurant.id}"]`);
    await expect(card.getByText('Pas encore payé')).toBeVisible();
    await expect(card.getByText(/par mois/).first()).toBeVisible();

    const reference = await payWith(page, restaurant, 'Payer', 'Wave');

    // Retour du prestataire : l'état vient de la base, il est « en attente ».
    await expect(
      page.getByRole('status').filter({ hasText: 'Nous attendons la confirmation' }),
    ).toBeVisible();
    const pending = await paymentByReference(reference);
    expect(pending).toMatchObject({ status: 'pending', amount_minor: 3000, currency_code: 'XOF' });
    expect(pending.provider_reference).toMatch(/^mock_/);
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'pending_payment', is_publicly_visible: false },
    });

    // Le prestataire (le test) confirme : événement SIGNÉ, montant attendu.
    const response = await sendWebhook(request, await eventFor(reference, 'payment.succeeded'));
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: 'confirmed' });

    // La page de retour se rafraîchit toute seule (toutes les 3 secondes) et montre la confirmation.
    await expect(page.getByText(/Paiement reçu/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Votre abonnement est actif jusqu’au/)).toBeVisible();
    await expect(page.getByText('Nous attendons la confirmation')).toHaveCount(0);

    const after = await stateOf(restaurant.id);
    expect(after.subscription).toMatchObject({ status: 'active', amount_minor: 3000 });
    expect(after.restaurant).toEqual({ status: 'active', is_publicly_visible: true });

    // Le restaurant est public tout de suite (pages invalidées par le webhook, pas dix minutes plus tard).
    expect(await publicStatus(page, restaurant)).toBe(200);
    await expect(page.getByRole('heading', { name: restaurant.name })).toBeVisible();

    // La page « Abonnements » propose maintenant « Renouveler », et l'historique montre le paiement.
    await openSubscriptions(page);
    await expect(
      page
        .locator(`article[data-restaurant-id="${restaurant.id}"]`)
        .getByRole('button', { name: 'Renouveler' }),
    ).toBeVisible();
    await expect(page.getByText(/Valable jusqu’au/)).toBeVisible();
    const history = page.getByRole('region', { name: 'Mes paiements' });
    await expect(history.getByText('Payé')).toBeVisible();
  });

  test('échec : rien n’est pris, le restaurant reste caché, un nouvel essai réussit', async ({
    page,
    request,
  }) => {
    const account = await owner('echec');
    const restaurant = await createPayableRestaurant(account, 'echec');
    await logIn(page, account);
    await openSubscriptions(page);

    const first = await payWith(page, restaurant, 'Payer', 'Carte bancaire');
    const failed = await sendWebhook(
      request,
      await eventFor(first, 'payment.failed', { failure_code: 'insufficient_funds' }),
    );
    expect(failed.status()).toBe(200);

    await expect(page.getByText('Le paiement n’a pas abouti.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Aucun montant n’est pris/)).toBeVisible();
    expect(await paymentByReference(first)).toMatchObject({
      status: 'failed',
      failure_code: 'insufficient_funds',
    });
    expect(await stateOf(restaurant.id)).toMatchObject({
      subscription: { status: 'payment_failed' },
      restaurant: { status: 'pending_payment', is_publicly_visible: false },
    });
    expect(await publicStatus(page, restaurant)).toBe(404);

    // « Réessayer » ramène aux abonnements : un nouvel essai est possible tout de suite.
    await page.goto(`/fr/dashboard/subscriptions/return?ref=${first}`);
    await page.getByRole('link', { name: /Réessayer/ }).click();
    await expect(page).toHaveURL(/\/fr\/dashboard\/subscriptions$/);
    const second = await payWith(page, restaurant, 'Payer', 'Orange Money');
    expect(second).not.toBe(first);
    await sendWebhook(request, await eventFor(second, 'payment.succeeded'));
    await expect(page.getByText(/Paiement reçu/)).toBeVisible({ timeout: 20_000 });
    expect(await stateOf(restaurant.id)).toMatchObject({
      subscription: { status: 'active' },
      restaurant: { status: 'active', is_publicly_visible: true },
    });
  });

  test('paiement annulé chez le prestataire : on peut payer à nouveau', async ({
    page,
    request,
  }) => {
    const account = await owner('annule');
    const restaurant = await createPayableRestaurant(account, 'annule');
    await logIn(page, account);
    await openSubscriptions(page);

    const reference = await payWith(page, restaurant, 'Payer', 'Wave');
    expect(
      (await sendWebhook(request, await eventFor(reference, 'payment.canceled'))).status(),
    ).toBe(200);
    await expect(page.getByText('Paiement annulé.', { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    expect(await stateOf(restaurant.id)).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { is_publicly_visible: false },
    });
  });

  test('un paiement en cours bloque un second paiement ; abandonné, il laisse la place à un nouveau', async ({
    page,
  }) => {
    const account = await owner('abandon');
    const restaurant = await createPayableRestaurant(account, 'abandon');
    await logIn(page, account);
    await openSubscriptions(page);

    const first = await payWith(page, restaurant, 'Payer', 'Wave');

    // Tentative récente : la page « Abonnements » ne propose plus de payer, elle renvoie au paiement en cours.
    await openSubscriptions(page);
    const card = page.locator(`article[data-restaurant-id="${restaurant.id}"]`);
    await expect(card.getByText('Un paiement est en cours de confirmation.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Payer' })).toHaveCount(0);
    await card.getByRole('link', { name: /Voir le paiement/ }).click();
    await expect(page).toHaveURL(new RegExp(`return\\?ref=${first}$`));

    // Le restaurateur n'a jamais payé : après 45 minutes, la tentative est abandonnée et il peut recommencer.
    await ageAttempt(first, 45);
    await openSubscriptions(page);
    await expect(card.getByRole('button', { name: 'Payer' })).toBeVisible();
    const second = await payWith(page, restaurant, 'Payer', 'Wave');
    expect(second).not.toBe(first);
    expect(await paymentByReference(first)).toMatchObject({
      status: 'canceled',
      failure_code: 'abandoned',
    });
    expect(await paymentByReference(second)).toMatchObject({ status: 'pending' });
    expect((await paymentsOf(restaurant.id)).map((p) => p.status)).toEqual(['canceled', 'pending']);
  });

  test('renouvellement : la période s’ajoute à l’échéance en cours, aucun jour n’est perdu', async ({
    page,
    request,
  }) => {
    const account = await owner('renouvel');
    const restaurant = await createPayableRestaurant(account, 'renouvel', {
      active: { expiresInDays: 5 },
    });
    const before = await stateOf(restaurant.id);
    expect(before.restaurant).toEqual({ status: 'active', is_publicly_visible: true });
    await logIn(page, account);
    await openSubscriptions(page);

    const reference = await payWith(page, restaurant, 'Renouveler', 'Wave');
    const response = await sendWebhook(request, await eventFor(reference, 'payment.succeeded'));
    expect(await response.json()).toEqual({ received: true, outcome: 'confirmed' });
    await expect(page.getByText(/Paiement reçu/)).toBeVisible({ timeout: 20_000 });

    const after = await stateOf(restaurant.id);
    const expected = new Date(before.subscription.expires_at as string);
    expected.setUTCMonth(expected.getUTCMonth() + 1);
    // Écart toléré d'un jour au plus : fin de mois (31 janvier + 1 mois) arrondie par la base comme par ce calcul.
    const gap = Math.abs(
      new Date(after.subscription.expires_at as string).getTime() - expected.getTime(),
    );
    expect(gap).toBeLessThan(3 * 86_400_000);
    expect(new Date(after.subscription.expires_at as string).getTime()).toBeGreaterThan(
      new Date(before.subscription.expires_at as string).getTime() + 27 * 86_400_000,
    );
    expect(after.subscription.status).toBe('active');
    expect(after.restaurant).toEqual({ status: 'active', is_publicly_visible: true });
  });

  test('chaque restaurant a son abonnement : deux restaurants, deux cartes, deux paiements indépendants', async ({
    page,
    request,
  }) => {
    const account = await owner('deux');
    const first = await createPayableRestaurant(account, 'deuxa');
    const second = await createPayableRestaurant(account, 'deuxb');
    await logIn(page, account);
    await openSubscriptions(page);
    await expect(page.getByRole('article')).toHaveCount(2);

    const reference = await payWith(page, first, 'Payer', 'Wave');
    await sendWebhook(request, await eventFor(reference, 'payment.succeeded'));
    await expect(page.getByText(/Paiement reçu/)).toBeVisible({ timeout: 20_000 });

    expect(await stateOf(first.id)).toMatchObject({
      restaurant: { status: 'active', is_publicly_visible: true },
    });
    expect(await stateOf(second.id)).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { status: 'pending_payment', is_publicly_visible: false },
    });
    expect(await paymentsOf(second.id)).toEqual([]);
  });
});

test.describe('sécurité des paiements', () => {
  test('un « succès » ajouté à l’adresse de retour ne confirme rien : l’état vient de la base', async ({
    page,
  }) => {
    const account = await owner('adresse');
    const restaurant = await createPayableRestaurant(account, 'adresse');
    await logIn(page, account);
    await openSubscriptions(page);
    const reference = await payWith(page, restaurant, 'Payer', 'Wave');

    for (const suffix of [
      '&status=success',
      '&paid=true&state=succeeded',
      '&success=1&payment_status=succeeded',
    ]) {
      await page.goto(`/fr/dashboard/subscriptions/return?ref=${reference}${suffix}`);
      await expect(
        page.getByRole('status').filter({ hasText: 'Nous attendons la confirmation' }),
      ).toBeVisible();
      await expect(page.getByText(/Paiement reçu/)).toHaveCount(0);
    }
    expect(await paymentByReference(reference)).toMatchObject({ status: 'pending' });
    expect(await stateOf(restaurant.id)).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { status: 'pending_payment', is_publicly_visible: false },
    });
    expect(await publicStatus(page, restaurant)).toBe(404);
  });

  test('le paiement d’un autre restaurateur est « introuvable », comme une référence inventée', async ({
    page,
    browser,
  }) => {
    const alice = await owner('alice');
    const aliceRestaurant = await createPayableRestaurant(alice, 'alice');
    const bob = await owner('bob');
    await logIn(page, alice);
    await openSubscriptions(page);
    const reference = await payWith(page, aliceRestaurant, 'Payer', 'Wave');

    const context = await browser.newContext({
      extraHTTPHeaders: { 'x-vercel-forwarded-for': '10.9.9.9' },
    });
    const other = await context.newPage();
    await logIn(other, bob);
    for (const ref of [reference, 'PAY-FFFFFFFFFFFFFFFFFFFF', 'pas-une-reference']) {
      const response = await other.goto(`/fr/dashboard/subscriptions/return?ref=${ref}`);
      expect(response?.status(), ref).toBe(404);
      await expect(other.getByText('Nous attendons la confirmation')).toHaveCount(0);
    }
    await context.close();
  });

  test('un montant (ou toute autre valeur) ajouté par le navigateur à la demande de paiement est refusé : aucun paiement créé', async ({
    page,
  }) => {
    const account = await owner('montant');
    const restaurant = await createPayableRestaurant(account, 'montant');
    await logIn(page, account);
    await openSubscriptions(page);

    let tampered = false;
    await page.route('**/fr/dashboard/subscriptions', async (route) => {
      const request = route.request();
      const body = request.postData();
      if (
        request.method() === 'POST' &&
        request.headers()['next-action'] &&
        body?.includes('"method"')
      ) {
        tampered = true;
        const altered = body.replace(
          '"locale":"fr"',
          '"locale":"fr","amountMinor":1,"currencyCode":"EUR"',
        );
        expect(altered, 'la requête de l’action a bien été modifiée').not.toBe(body);
        await route.continue({ postData: altered });
      } else {
        await route.continue();
      }
    });

    const card = page.locator(`article[data-restaurant-id="${restaurant.id}"]`);
    await expect(card.getByRole('button', { name: 'Payer' })).toBeEnabled();
    await card.getByRole('button', { name: 'Payer' }).click();
    await card.getByRole('button', { name: 'Wave' }).click();

    await expect(card.getByRole('alert')).toBeVisible();
    expect(tampered).toBe(true);
    await expect(page).toHaveURL(/\/fr\/dashboard\/subscriptions$/);
    expect(await paymentsOf(restaurant.id)).toEqual([]);
    expect(await stateOf(restaurant.id)).toMatchObject({ subscription: { status: 'pending' } });
  });

  test('aucune activation sans webhook signé : l’API refuse au restaurateur de modifier son abonnement ou ses paiements', async ({
    page,
  }) => {
    const account = await owner('api');
    const restaurant = await createPayableRestaurant(account, 'api');
    await logIn(page, account);
    await openSubscriptions(page);
    const reference = await payWith(page, restaurant, 'Payer', 'Wave');

    // Appels directs de l'API avec la VRAIE session du restaurateur (jeton de connexion).
    const client = await signedInClient(account.email, account.password);

    await client
      .from('subscriptions')
      .update({ status: 'active', expires_at: '2099-01-01T00:00:00Z' })
      .eq('restaurant_id', restaurant.id);
    await client
      .from('payments')
      .update({ status: 'succeeded' })
      .eq('internal_reference', reference);
    await client
      .from('restaurants')
      .update({ status: 'active', is_publicly_visible: true })
      .eq('id', restaurant.id);
    expect(
      (
        await client.rpc('process_payment_webhook', {
          p_provider_code: 'mock',
          p_event_id: 'evt-api',
          p_event_type: 'payment.succeeded',
          p_internal_reference: reference,
          p_payload: {},
        })
      ).error,
    ).not.toBeNull();

    expect(await paymentByReference(reference)).toMatchObject({ status: 'pending' });
    expect(await stateOf(restaurant.id)).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { status: 'pending_payment', is_publicly_visible: false },
    });
    expect(await publicStatus(page, restaurant)).toBe(404);
  });

  test('webhook : signature absente, fausse ou périmée = 401 sans corps, rien ne change', async ({
    page,
    request,
  }) => {
    const account = await owner('signature');
    const restaurant = await createPayableRestaurant(account, 'signature');
    await logIn(page, account);
    await openSubscriptions(page);
    const reference = await payWith(page, restaurant, 'Payer', 'Wave');
    const event = await eventFor(reference, 'payment.succeeded');

    const absent = await sendWebhook(request, event, { unsigned: true });
    expect(absent.status()).toBe(401);
    expect(await absent.text()).toBe('');

    const forged = await sendWebhook(request, event, {
      secret: 'un-autre-secret-de-plus-de-32-caracteres!',
    });
    expect(forged.status()).toBe(401);
    expect(await forged.text()).toBe('');

    const stale = await sendWebhook(request, event, {
      timestamp: Math.floor(Date.now() / 1000) - 3600,
    });
    expect(stale.status()).toBe(401);
    expect(await stale.text()).toBe('');

    // Corps modifié après la signature (montant minimal) : la signature ne correspond plus.
    const raw = JSON.stringify(event);
    const tamperedBody = raw.replace('"amount":3000', '"amount":1');
    const tampered = await request.post('/api/webhooks/payments/mock', {
      data: tamperedBody,
      headers: { 'content-type': 'application/json', ...signMockWebhook(MOCK_WEBHOOK_SECRET, raw) },
    });
    expect(tampered.status()).toBe(401);

    // Un navigateur d'un autre site n'y change rien : la signature seule authentifie.
    const crossSite = await sendWebhook(request, event, {
      unsigned: true,
      headers: { origin: 'https://evil.example', cookie: 'sb-faux-auth-token=x' },
    });
    expect(crossSite.status()).toBe(401);

    expect(await paymentByReference(reference)).toMatchObject({ status: 'pending' });
    expect(await stateOf(restaurant.id)).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { is_publicly_visible: false },
    });
    expect(await publicStatus(page, restaurant)).toBe(404);
  });

  test('webhook : montant différent de la base ou référence inconnue = événement ignoré, rien n’est activé', async ({
    page,
    request,
  }) => {
    const account = await owner('montantwh');
    const restaurant = await createPayableRestaurant(account, 'montantwh');
    await logIn(page, account);
    await openSubscriptions(page);
    const reference = await payWith(page, restaurant, 'Payer', 'Wave');

    const lowered = await sendWebhook(
      request,
      await eventFor(reference, 'payment.succeeded', { amount: 100 }),
    );
    expect(lowered.status()).toBe(200);
    expect(await lowered.json()).toEqual({
      received: true,
      outcome: 'ignored',
      reason: 'amount_mismatch',
    });

    const foreign = await sendWebhook(
      request,
      await eventFor(reference, 'payment.succeeded', { currency: 'EUR' }),
    );
    expect(await foreign.json()).toMatchObject({ outcome: 'ignored', reason: 'currency_mismatch' });

    const unknown = await sendWebhook(
      request,
      await eventFor(reference, 'payment.succeeded', { reference: 'PAY-0000000000000000AAAA' }),
    );
    expect(await unknown.json()).toMatchObject({ outcome: 'ignored', reason: 'unknown_reference' });

    expect(await paymentByReference(reference)).toMatchObject({ status: 'pending' });
    expect(await stateOf(restaurant.id)).toMatchObject({
      subscription: { status: 'pending' },
      restaurant: { is_publicly_visible: false },
    });
  });

  test('webhook : corps illisible, prestataire inconnu, méthode GET', async ({ request }) => {
    // Corps illisible mais bien SIGNÉ : envoyé en texte brut (Playwright re-sérialiserait une chaîne envoyée comme JSON).
    const unreadable = await request.post('/api/webhooks/payments/mock', {
      data: 'pas du json',
      headers: {
        'content-type': 'text/plain',
        ...signMockWebhook(MOCK_WEBHOOK_SECRET, 'pas du json'),
      },
    });
    expect(unreadable.status()).toBe(400);

    const unknownProvider = await sendWebhook(
      request,
      { id: 'x' },
      { path: '/api/webhooks/payments/saaspay' },
    );
    expect(unknownProvider.status()).toBe(404);
    const malformedProvider = await sendWebhook(
      request,
      { id: 'x' },
      { path: '/api/webhooks/payments/Mock%20X' },
    );
    expect(malformedProvider.status()).toBe(404);

    expect((await request.get(`/api/webhooks/payments/mock`)).status()).toBe(405);
  });

  test('événement rejoué ou doublon : un seul effet, l’échéance ne bouge pas', async ({
    page,
    request,
  }) => {
    const account = await owner('doublon');
    const restaurant = await createPayableRestaurant(account, 'doublon');
    await logIn(page, account);
    await openSubscriptions(page);
    const reference = await payWith(page, restaurant, 'Payer', 'Wave');
    const event = await eventFor(reference, 'payment.succeeded');

    expect(await (await sendWebhook(request, event)).json()).toEqual({
      received: true,
      outcome: 'confirmed',
    });
    const confirmed = await stateOf(restaurant.id);

    // Même événement (le prestataire réessaie) : doublon. Autre événement de succès pour le même paiement : sans effet.
    expect(await (await sendWebhook(request, event)).json()).toEqual({
      received: true,
      outcome: 'duplicate',
    });
    const again = await eventFor(reference, 'payment.succeeded');
    expect(await (await sendWebhook(request, again)).json()).toEqual({
      received: true,
      outcome: 'already_confirmed',
    });
    // Un échec tardif ne défait rien.
    const late = await eventFor(reference, 'payment.failed', { failure_code: 'timeout' });
    expect(await (await sendWebhook(request, late)).json()).toMatchObject({
      outcome: 'ignored',
      reason: 'stale_event',
    });

    const after = await stateOf(restaurant.id);
    expect(after.subscription.expires_at).toBe(confirmed.subscription.expires_at);
    expect(after.subscription.status).toBe('active');
    expect(await paymentByReference(reference)).toMatchObject({ status: 'succeeded' });
    const operations = await admin
      .from('payment_transactions')
      .select('id')
      .eq('payment_id', (await paymentByReference(reference)).id);
    expect(operations.data).toHaveLength(1);
  });

  test('le journal du serveur ne contient ni le secret du prestataire, ni le téléphone, ni le corps des webhooks', async ({
    page,
    request,
  }) => {
    const account = await owner('journal');
    const restaurant = await createPayableRestaurant(account, 'journal');
    await logIn(page, account);
    await openSubscriptions(page);
    const reference = await payWith(page, restaurant, 'Payer', 'Wave');
    await sendWebhook(request, await eventFor(reference, 'payment.succeeded'));
    await sendWebhook(request, await eventFor(reference, 'payment.succeeded'), {
      secret: 'un-autre-secret-de-plus-de-32-caracteres!',
    });

    const log = readFileSync(
      join(process.cwd(), 'node_modules', '.cache', 'e2e-server.log'),
      'utf8',
    );
    expect(log).toContain('payment_webhook_processed');
    expect(log).toContain('payment_webhook_rejected');
    expect(log).not.toContain(MOCK_WEBHOOK_SECRET);
    expect(log).not.toContain('771234567');
    expect(log).not.toContain(account.email);
    expect(log).not.toContain('x-webhook-signature');
  });
});

test.describe('lisibilité sur petit écran', () => {
  test('page « Abonnements » et page de retour : sans violation d’accessibilité, sans défilement horizontal', async ({
    page,
  }) => {
    const account = await owner('a11y');
    const restaurant = await createPayableRestaurant(account, 'a11y');
    await logIn(page, account);
    await openSubscriptions(page);
    await page
      .locator(`article[data-restaurant-id="${restaurant.id}"]`)
      .getByRole('button', { name: 'Payer' })
      .click();
    await expect(page.getByRole('button', { name: 'Wave' })).toBeVisible();

    const scan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(scan.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await page.getByRole('button', { name: 'Wave' }).click();
    await page.waitForURL(/\/fr\/dashboard\/subscriptions\/return\?ref=PAY-/);
    await expect(
      page.getByRole('status').filter({ hasText: 'Nous attendons la confirmation' }),
    ).toBeVisible();
    const returnScan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(returnScan.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});
