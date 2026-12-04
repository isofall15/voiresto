import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn } from './helpers/accounts';
import { createAdminWith, createSuperadmin, openAdmin } from './helpers/admin-session';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';

// Administration de la plateforme (prompt 22), sur le serveur de production et la vraie pile locale : qui ouvre chaque
// nouvelle page, affichage sur petit et grand écran, et saisies refusées. Ce fichier ne modifie RIEN de commun : il peut
// tourner en même temps que les autres. Les effets visibles sur le site public (tarif, mise en avant, publicité, langue,
// pays, rayon) sont éprouvés à part, seuls, dans platform-effects.exclusive.spec.ts.
const db = adminClient();
const NOT_FOUND = 'Page introuvable';
const SOME_ID = '3f8b2d4e-9a1c-4d5b-8e7f-0a1b2c3d4e5f';

const ADS_PAGES: [string, string][] = [
  ['/fr/admin/sponsored', 'Mises en avant'],
  ['/fr/admin/advertisements', 'Publicités'],
  ['/fr/admin/advertisements/new', 'Nouvelle publicité'],
];
const OTHER_PAGES: [string, string][] = [
  ['/fr/admin/geography', 'Géographie'],
  ['/fr/admin/languages', 'Langues'],
  ['/fr/admin/pricing', 'Tarifs et paiements'],
  ['/fr/admin/settings', 'Paramètres de la plateforme'],
];
/** Fiches : un identifiant quelconque suffit à éprouver le refus. */
const DETAIL_PAGES = [`/fr/admin/advertisements/${SOME_ID}`, `/fr/admin/geography/${SOME_ID}`];
const ALL_PATHS = [...ADS_PAGES, ...OTHER_PAGES].map(([path]) => path).concat(DETAIL_PAGES);

test.afterAll(async () => {
  await deleteCreatedAccounts().catch(() => undefined);
});

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const notFound = (page: Page) => page.getByRole('heading', { name: NOT_FOUND });

async function expectClean(page: Page, path: string): Promise<void> {
  expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    `${path} : pas de défilement horizontal`,
  ).toBeLessThanOrEqual(0);
}

test.describe('administration de la plateforme : accès', () => {
  test('visiteur renvoyé à la connexion, restaurateur sans aucune page', async ({ page }) => {
    for (const path of ALL_PATHS) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/fr\/login(\?|$)/);
    }

    await logIn(page, await createAccount('p22-resto'));
    for (const path of ALL_PATHS) {
      await page.goto(path);
      await expect(notFound(page), path).toBeVisible();
    }
  });

  test('administrateur sans permission : rien ne s’ouvre', async ({ page }) => {
    await openAdmin(page, await createAdminWith('p22-sans'));
    for (const path of ALL_PATHS) {
      await page.goto(path);
      await expect(notFound(page), path).toBeVisible();
    }
  });

  test('avec « ads:manage » seule : publicités et mises en avant, rien d’autre', async ({ page }) => {
    await openAdmin(page, await createAdminWith('p22-pub', ['ads:manage']));
    for (const [path, title] of ADS_PAGES) {
      await page.goto(path);
      await expect(heading(page, title), path).toBeVisible();
    }
    for (const [path] of OTHER_PAGES) {
      await page.goto(path);
      await expect(notFound(page), path).toBeVisible();
    }
  });
});

test.describe('administration de la plateforme : pages et saisies', () => {
  test('superadministrateur : chaque page s’ouvre, accessible et sans défilement horizontal', async ({ page }) => {
    await openAdmin(page, await createSuperadmin('p22-pages'));
    for (const [path, title] of [...ADS_PAGES, ...OTHER_PAGES]) {
      await page.goto(path);
      await expect(heading(page, title), path).toBeVisible();
      await expectClean(page, path);
    }

    const country = await db.from('countries').select('id').eq('iso2', 'SN').single();
    expect(country.error).toBeNull();
    const detail = `/fr/admin/geography/${country.data!.id as string}`;
    await page.goto(detail);
    await expect(heading(page, 'Sénégal')).toBeVisible();
    await expectClean(page, detail);

    // Chaque moyen de paiement porte son nom (jamais la clé d'un texte absent).
    await page.goto('/fr/admin/pricing');
    const senegal = page.locator('details').filter({ has: page.locator('summary', { hasText: 'Sénégal' }) });
    await senegal.locator('summary').click();
    for (const label of ['Wave', 'Orange Money', 'Carte bancaire']) {
      await expect(senegal.getByRole('checkbox', { name: label, exact: true }), label).toBeVisible();
    }

    // La liste des langues ne propose jamais de désactiver le français.
    await page.goto('/fr/admin/languages');
    const french = page
      .getByRole('list', { name: 'Liste des langues' })
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { level: 2, name: 'Français' }) });
    await expect(french.getByText('Langue principale, toujours active.')).toBeVisible();
    await expect(french.getByRole('button')).toHaveCount(0);
  });

  test('adresse dangereuse, rayon impossible et montant nul : refusés, rien n’est enregistré', async ({ page }) => {
    await openAdmin(page, await createSuperadmin('p22-saisies'));
    const advertiser = `Annonceur refusé ${Date.now().toString(36)}`;

    await page.goto('/fr/admin/advertisements/new');
    // Page interactive avant la saisie.
    await expect(page.getByRole('button', { name: 'Créer' })).toBeEnabled();
    await page.getByLabel('Annonceur (affiché avec l’image)').fill(advertiser);
    await page.getByLabel('Titre interne').fill('Essai refusé');
    for (const url of ['javascript:alert(1)', 'http://exemple.com', 'https://localhost/offre', 'data:text/html,x']) {
      await page.getByLabel('Adresse de destination').fill(url);
      await page.getByRole('button', { name: 'Créer' }).click();
      await expect(page.getByText(/^Adresse refusée/), url).toBeVisible();
      await expect(page).toHaveURL(/\/advertisements\/new$/);
    }
    const created = await db.from('advertisements').select('id').eq('advertiser_name', advertiser);
    expect(created.error).toBeNull();
    expect(created.data).toEqual([]);

    await page.goto('/fr/admin/settings');
    const radius = page.locator('form').filter({ has: page.getByRole('group', { name: 'Rayon des sponsorisés' }) });
    await expect(radius.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
    await radius.getByLabel('Distance en kilomètres').fill('0');
    await radius.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(radius.getByText(/Un nombre entier de/)).toBeVisible();
    await expect(radius.getByText('Paramètre enregistré.')).toHaveCount(0);

    await page.goto('/fr/admin/pricing');
    const price = page.getByRole('form', { name: 'Mise en avant' });
    await expect(price.getByRole('button', { name: 'Publier ce prix' })).toBeEnabled();
    await price.getByLabel('Montant pour un mois').fill('0');
    await price.getByRole('button', { name: 'Publier ce prix' }).click();
    await expect(price.getByText(/Écrivez un montant positif/)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
