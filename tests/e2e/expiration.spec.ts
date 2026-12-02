import AxeBuilder from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { acquireFileLock, CRON_LOCK_DIR } from './helpers/cron-lock';
import { CRON_PATH, E2E_CRON_SECRET } from './helpers/cron-secret';
import { expect, test as baseTest } from './helpers/fixtures';
import { adminClient, mailpitUrl } from './helpers/local-stack';
import {
  archiveRestaurantsOf,
  createPayableRestaurant,
  enableSenegalPaymentMethods,
  eventFor,
  sendWebhook,
  stateOf,
  type PayableRestaurant,
} from './helpers/payments';

// Expiration automatique des abonnements (prompt 19), de bout en bout : vrai navigateur, vrai serveur de production, vraie base,
// vraie route de la tâche planifiée (appelée comme Vercel Cron, avec le secret) et vrai courrier de test (Mailpit, par SMTP).
// L'horloge est celle de la BASE : le test « avance le temps » en reculant la date d'échéance de l'abonnement.
// Parcours : échéance dépassée → la tâche expire l'abonnement, le restaurant devient invisible (recherche et page publique), le
// propriétaire garde l'accès à son espace et est prévenu (cloche, centre de notifications, e-mail), il renouvelle, le webhook signé
// confirme, le restaurant réapparaît. Sécurité de la route : sans secret, mauvais secret, mauvaise méthode = refusés, rien ne change.
// Le journal financier est immuable : les restaurants d'essai sont ARCHIVÉS (invisibles) et les comptes qui ont payé restent.

// Un seul test de ce fichier à la fois, tous processus confondus : la tâche traite TOUS les abonnements échus, donc aussi ceux
// des autres tests (helpers/cron-lock.ts). Le verrou est libéré après le nettoyage (`afterEach`) ; son attente a son propre délai
// et ne consomme pas celui du test.
const test = baseTest.extend<{ cronLock: void }>({
  cronLock: [
    async ({}, provide) => {
      const release = await acquireFileLock(CRON_LOCK_DIR);
      try {
        await provide();
      } finally {
        await release();
      }
    },
    { auto: true, timeout: 600_000 },
  ],
});

const admin = adminClient();
const mine: TestAccount[] = [];
const DAY = 86_400_000;

test.beforeAll(async () => {
  await enableSenegalPaymentMethods();
});

test.afterEach(async () => {
  for (const account of mine.splice(0)) await archiveRestaurantsOf(account);
  await deleteCreatedAccounts().catch(() => undefined);
});

async function owner(label: string): Promise<TestAccount> {
  const account = await createAccount(label);
  mine.push(account);
  return account;
}

const bearer = (secret: string = E2E_CRON_SECRET) => ({ authorization: `Bearer ${secret}` });

/** Appelle la tâche comme Vercel Cron : GET avec le secret. */
async function runCron(request: APIRequestContext) {
  const response = await request.get(CRON_PATH, { headers: bearer() });
  expect(response.status(), 'la tâche répond 200').toBe(200);
  return (await response.json()) as {
    ok: boolean;
    status: string;
    expired: number;
    remindersCreated: number;
    emailsSent: number;
    emailsFailed: number;
    emailsSkipped: string | null;
  };
}

/** « Avance l'horloge » : l'échéance de l'abonnement est reculée (la tâche compare avec l'horloge de la base). */
async function expireIn(restaurantId: string, deltaMs: number): Promise<void> {
  const written = await admin
    .from('subscriptions')
    .update({ expires_at: new Date(Date.now() + deltaMs).toISOString() })
    .eq('restaurant_id', restaurantId);
  expect(written.error).toBeNull();
}

let senegalId: string | undefined;
async function senegal(): Promise<string> {
  if (!senegalId) {
    const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
    senegalId = country.data!.id as string;
  }
  return senegalId;
}

/** Le restaurant figure-t-il dans les résultats de la recherche publique (par son nom, dans son pays) ? */
async function inSearch(
  request: APIRequestContext,
  restaurant: PayableRestaurant,
): Promise<boolean> {
  const response = await request.get(
    `/api/search?q=${encodeURIComponent(restaurant.name)}&country=${await senegal()}`,
  );
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { results: Array<{ slug: string }> };
  return body.results.some((result) => result.slug === restaurant.slug);
}

async function publicStatus(page: Page, restaurant: PayableRestaurant): Promise<number> {
  const response = await page.goto(`/fr/restaurants/${restaurant.slug}`);
  return response?.status() ?? 0;
}

async function mailsTo(address: string): Promise<Array<{ ID: string; Subject: string }>> {
  const response = await fetch(
    `${mailpitUrl()}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`,
  );
  expect(response.ok).toBe(true);
  return (
    ((await response.json()) as { messages: Array<{ ID: string; Subject: string }> }).messages ?? []
  );
}

async function waitForMails(address: string, count: number) {
  await expect
    .poll(async () => (await mailsTo(address)).length, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(count);
  return mailsTo(address);
}

const bell = (page: Page) => page.getByRole('link', { name: /^Notifications/ });

test.describe('expiration automatique', () => {
  test('échéance dépassée : invisible au public, accès conservé, propriétaire prévenu, renouvellement puis réapparition', async ({
    page,
    request,
  }) => {
    const account = await owner('expire');
    const restaurant = await createPayableRestaurant(account, 'expire', {
      active: { expiresInDays: 5 },
    });
    await logIn(page, account);

    // Le restaurant à jour est public et dans la recherche.
    expect(await publicStatus(page, restaurant)).toBe(200);
    expect(await inSearch(request, restaurant)).toBe(true);
    await page.goto('/fr/dashboard');
    await expect(bell(page)).toHaveAccessibleName('Notifications');

    // « Le temps passe » : l'échéance est dépassée d'un jour.
    await expireIn(restaurant.id, -DAY);

    // Filet de sécurité : AVANT le passage de la tâche, la recherche ne montre déjà plus le restaurant (la base compare l'échéance à son horloge).
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'active', is_publicly_visible: true },
      subscription: { status: 'active' },
    });
    expect(await inSearch(request, restaurant)).toBe(false);

    // La tâche planifiée passe.
    const first = await runCron(request);
    expect(first).toMatchObject({ ok: true, emailsSkipped: null });
    expect(first.expired).toBeGreaterThanOrEqual(1);
    expect(first.emailsSent).toBeGreaterThanOrEqual(1);

    // Abonnement expiré, restaurant inactif et invisible : page publique introuvable, absent de la recherche.
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'inactive', is_publicly_visible: false },
      subscription: { status: 'expired' },
    });
    expect(await publicStatus(page, restaurant)).toBe(404);
    expect(await inSearch(request, restaurant)).toBe(false);

    // Le propriétaire GARDE l'accès à son espace : il voit son restaurant et sa cloche annonce une notification non lue.
    await page.goto('/fr/dashboard');
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();
    await expect(bell(page)).toHaveAccessibleName('Notifications, 1 non lue');
    await expect(page.getByText(restaurant.name).first()).toBeVisible();
    const manage = await page.goto(`/fr/dashboard/restaurants/${restaurant.id}`);
    expect(manage?.status()).toBe(200);
    await expect(page.getByText(restaurant.name).first()).toBeVisible();

    // Le centre de notifications dit ce qui s'est passé et propose d'aller renouveler.
    await bell(page).click();
    await expect(page).toHaveURL(/\/fr\/dashboard\/notifications$/);
    const item = page
      .getByRole('listitem')
      .filter({ hasText: `L’abonnement de ${restaurant.name} a expiré.` });
    await expect(item).toBeVisible();
    await expect(item.getByText('Non lue')).toBeVisible();
    await expect(item.getByRole('link', { name: 'Voir mes abonnements' })).toBeVisible();

    // L'e-mail est parti, dans la langue du propriétaire, texte seul, avec le lien vers ses abonnements.
    const [mail] = await waitForMails(account.email, 1);
    expect(mail?.Subject).toBe(`Nearesto : l’abonnement de ${restaurant.name} a expiré`);
    const full = await (await fetch(`${mailpitUrl()}/api/v1/message/${mail!.ID}`)).json();
    expect(full.Text).toContain('/fr/dashboard/subscriptions');
    expect(full.HTML ?? '').toBe('');

    // Marquer comme lue : le compteur de la cloche disparaît (la page se relit depuis la base).
    await item.getByRole('button', { name: 'Marquer comme lue' }).click();
    await expect(item.getByText('Non lue')).toHaveCount(0);
    await expect(item.getByRole('button', { name: 'Marquer comme lue' })).toHaveCount(0);
    await page.goto('/fr/dashboard');
    await expect(bell(page)).toHaveAccessibleName('Notifications');

    // La page « Abonnements » explique la situation et propose « Renouveler ».
    await page.goto('/fr/dashboard/subscriptions');
    const card = page.locator(`article[data-restaurant-id="${restaurant.id}"]`);
    await expect(
      card.getByText(/Cet abonnement a expiré\. Votre restaurant n’est plus visible/),
    ).toBeVisible();
    await expect(card.getByRole('button', { name: 'Renouveler' })).toBeEnabled();

    // Rejouer la tâche ne change rien : pas de nouveau message, état identique.
    const second = await runCron(request);
    expect(second.ok).toBe(true);
    expect(await mailsTo(account.email)).toHaveLength(1);
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'inactive', is_publicly_visible: false },
      subscription: { status: 'expired' },
    });

    // Renouvellement : le propriétaire paie, le prestataire (le test) confirme par un événement SIGNÉ.
    await card.getByRole('button', { name: 'Renouveler' }).click();
    await card.getByRole('button', { name: 'Wave' }).click();
    await page.waitForURL(/\/fr\/dashboard\/subscriptions\/return\?ref=PAY-[0-9A-F]{20}$/);
    const reference = new URL(page.url()).searchParams.get('ref')!;
    // Tant que rien n'est confirmé, rien ne change.
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'inactive', is_publicly_visible: false },
      subscription: { status: 'expired' },
    });
    const confirmed = await sendWebhook(request, await eventFor(reference, 'payment.succeeded'));
    expect(confirmed.status()).toBe(200);
    expect(await confirmed.json()).toEqual({ received: true, outcome: 'confirmed' });
    await expect(page.getByText(/Paiement reçu/)).toBeVisible({ timeout: 20_000 });

    // Le restaurant est de nouveau actif, visible, dans la recherche, et sa page publique réapparaît tout de suite.
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'active', is_publicly_visible: true },
      subscription: { status: 'active' },
    });
    expect(await publicStatus(page, restaurant)).toBe(200);
    await expect(page.getByRole('heading', { name: restaurant.name })).toBeVisible();
    expect(await inSearch(request, restaurant)).toBe(true);

    // Le propriétaire est prévenu que son restaurant est de nouveau visible.
    await page.goto('/fr/dashboard/notifications');
    await expect(
      page
        .getByRole('listitem')
        .filter({ hasText: `Merci ! ${restaurant.name} est de nouveau visible.` }),
    ).toBeVisible();
  });
});

test.describe('rappels avant l’expiration', () => {
  test('un seul rappel par échéance, dans l’application et par e-mail, même si la tâche est rejouée', async ({
    page,
    request,
  }) => {
    const account = await owner('rappel');
    const restaurant = await createPayableRestaurant(account, 'rappel', {
      active: { expiresInDays: 2 },
    });
    await logIn(page, account);

    const first = await runCron(request);
    expect(first.remindersCreated).toBeGreaterThanOrEqual(2);
    const [mail] = await waitForMails(account.email, 1);
    expect(mail?.Subject).toBe('Nearesto : votre abonnement expire dans 3 jours');

    await page.goto('/fr/dashboard');
    await expect(bell(page)).toHaveAccessibleName('Notifications, 1 non lue');
    await page.goto('/fr/dashboard/notifications');
    await expect(
      page
        .getByRole('listitem')
        .filter({ hasText: `L’abonnement de ${restaurant.name} expire dans 3 jours.` }),
    ).toHaveCount(1);

    // Rejouée : ni nouveau rappel, ni nouvel e-mail.
    const second = await runCron(request);
    expect(second.ok).toBe(true);
    await page.reload();
    await expect(
      page.getByRole('listitem').filter({ hasText: `L’abonnement de ${restaurant.name} expire` }),
    ).toHaveCount(1);
    expect(await mailsTo(account.email)).toHaveLength(1);
    // Le restaurant, lui, reste visible : il n'a pas expiré.
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'active', is_publicly_visible: true },
    });
  });
});

test.describe('route de la tâche planifiée', () => {
  test('sans secret, avec un mauvais secret, avec une mauvaise méthode : tout est refusé, rien ne change', async ({
    request,
  }) => {
    const account = await owner('api');
    const restaurant = await createPayableRestaurant(account, 'api', {
      active: { expiresInDays: 5 },
    });
    await expireIn(restaurant.id, -DAY);

    const none = await request.get(CRON_PATH);
    expect(none.status()).toBe(401);
    expect(await none.text()).toBe('');

    for (const authorization of [
      `Bearer ${E2E_CRON_SECRET}x`,
      'Bearer faux',
      `Basic ${E2E_CRON_SECRET}`,
      E2E_CRON_SECRET,
    ]) {
      const refused = await request.get(CRON_PATH, { headers: { authorization } });
      expect(refused.status(), authorization).toBe(401);
      expect(await refused.text()).toBe('');
    }
    // Le secret placé dans l'adresse ou dans un autre en-tête ne suffit pas.
    expect((await request.get(`${CRON_PATH}?secret=${E2E_CRON_SECRET}`)).status()).toBe(401);
    expect(
      (await request.get(CRON_PATH, { headers: { 'x-cron-secret': E2E_CRON_SECRET } })).status(),
    ).toBe(401);

    // Une mauvaise méthode est refusée MÊME avec le bon secret (HEAD comprise : Next.js la ferait sinon répondre par GET).
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const) {
      const refused = await request.fetch(CRON_PATH, { method, headers: bearer() });
      expect(refused.status(), method).toBe(405);
      expect(refused.headers().allow).toBe('GET');
    }

    // Aucun refus n'a rien changé : le restaurant échu n'est pas encore traité par la base.
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'active' },
      subscription: { status: 'active' },
    });

    // Avec le bon secret, la tâche traite le restaurant. La réponse ne porte que des compteurs, jamais le secret.
    const ok = await request.get(CRON_PATH, { headers: bearer() });
    expect(ok.status()).toBe(200);
    expect(ok.headers()['cache-control']).toBe('no-store');
    const text = await ok.text();
    expect(text).not.toContain(E2E_CRON_SECRET);
    expect(text).not.toContain(restaurant.slug);
    expect(Object.keys(JSON.parse(text)).sort()).toEqual([
      'emailsFailed',
      'emailsSent',
      'emailsSkipped',
      'expirationFailures',
      'expired',
      'failedSteps',
      'ok',
      'remindersCreated',
      'status',
      'truncated',
    ]);
    expect(await stateOf(restaurant.id)).toMatchObject({
      restaurant: { status: 'inactive', is_publicly_visible: false },
      subscription: { status: 'expired' },
    });
  });
});

test.describe('lisibilité sur petit écran', () => {
  test('cloche et centre de notifications : sans violation d’accessibilité, sans défilement horizontal', async ({
    page,
    request,
  }) => {
    const account = await owner('a11y');
    const restaurant = await createPayableRestaurant(account, 'a11y', {
      active: { expiresInDays: 1 },
    });
    await logIn(page, account);
    await runCron(request);

    await page.goto('/fr/dashboard');
    await expect(bell(page)).toHaveAccessibleName('Notifications, 1 non lue');
    const dashboardScan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(dashboardScan.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

    await page.goto('/fr/dashboard/notifications');
    await expect(
      page.getByRole('listitem').filter({ hasText: `L’abonnement de ${restaurant.name} expire` }),
    ).toBeVisible();
    const scan = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(scan.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
});
