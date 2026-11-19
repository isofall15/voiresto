import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe("page d'accueil", () => {
  // Depuis l'internationalisation, la racine redirige selon la langue du navigateur ;
  // Playwright envoie « en-US » par défaut. Ce parcours vérifie le cas d'un navigateur en français
  // (les autres cas sont dans i18n.spec.ts).
  test.use({ locale: 'fr-FR' });

  test('répond, redirige vers la langue par défaut et affiche le titre', async ({ page }) => {
    const response = await page.goto('/');

    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/fr$/);
    await expect(page).toHaveTitle('Nearesto');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.getByRole('heading', { level: 1, name: 'Nearesto' })).toBeVisible();
  });

  test("envoie les en-têtes de sécurité et n'annonce pas la technologie du serveur", async ({
    request,
  }) => {
    const response = await request.get('/fr');
    const headers = response.headers();

    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['permissions-policy']).toContain('geolocation=(self)');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('ne présente aucune violation d’accessibilité détectable automatiquement', async ({
    page,
  }) => {
    await page.goto('/fr');
    const results = await new AxeBuilder({ page }).analyze();

    expect(results.violations).toEqual([]);
  });

  test('renvoie une erreur 404 pour une langue inconnue', async ({ request }) => {
    const response = await request.get('/xx');

    expect(response.status()).toBe(404);
  });
});
