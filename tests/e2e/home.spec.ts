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
    // Titre propre à l'accueil depuis le référencement (prompt 24) ; auparavant le titre commun « Voiresto ».
    await expect(page).toHaveTitle('Voiresto | Restaurants près de chez vous');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.getByRole('heading', { level: 1, name: 'Voiresto' })).toBeVisible();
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

  test('n’étire aucun logo : chacun garde les proportions de son fichier (en-tête, accueil, pied de page)', async ({
    page,
  }) => {
    await page.goto('/fr');
    const logos = page.locator('img[alt="Voiresto"]');
    await expect(logos).toHaveCount(3);

    for (let index = 0; index < 3; index += 1) {
      const logo = logos.nth(index);
      await logo.scrollIntoViewIfNeeded();
      await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      const drift = await logo.evaluate((img: HTMLImageElement) => {
        const shown = img.getBoundingClientRect();
        return Math.abs(shown.width / shown.height / (img.naturalWidth / img.naturalHeight) - 1);
      });
      // 2 % de marge pour les arrondis de pixels.
      expect(drift, `logo n° ${index + 1}`).toBeLessThan(0.02);
    }
  });

  test('sert les icônes de la marque (dossier public/icons)', async ({ request }) => {
    for (const path of ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png']) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type'], path).toBe('image/png');
    }
  });

  test('renvoie une erreur 404 pour une langue inconnue', async ({ request }) => {
    const response = await request.get('/xx');

    expect(response.status()).toBe(404);
  });

  test('réseau lent : rien n’est téléchargé avant l’appui, et l’appui reçoit un retour immédiat', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const asked: string[] = [];
    // La page demandée est retenue, comme sur un réseau très lent.
    await page.route(/\/fr\/search(\?|$)/, async (route) => {
      asked.push(route.request().url());
      await held;
      await route.continue();
    });
    await page.goto('/fr', { waitUntil: 'networkidle' });
    expect(asked, 'aucun téléchargement à l’avance').toEqual([]);

    await page.getByRole('contentinfo').getByRole('link', { name: 'Recherche' }).click();
    await expect(page.getByTestId('link-pending')).toBeVisible();

    release();
    await expect(page).toHaveURL(/\/fr\/search$/);
    await expect(page.getByTestId('link-pending')).toHaveCount(0);
  });
});
