import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const languages = [
  { code: 'fr', dir: 'ltr', title: 'Recherche', name: 'Français' },
  { code: 'en', dir: 'ltr', title: 'Search', name: 'English' },
  { code: 'es', dir: 'ltr', title: 'Buscar', name: 'Español' },
  { code: 'pt', dir: 'ltr', title: 'Pesquisar', name: 'Português' },
  { code: 'ar', dir: 'rtl', title: 'بحث', name: 'العربية' },
] as const;

test.describe('langue et sens d’écriture', () => {
  for (const { code, dir } of languages) {
    test(`/${code} affiche lang="${code}" dir="${dir}"`, async ({ page }) => {
      const response = await page.goto(`/${code}`);

      expect(response?.status()).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', code);
      await expect(page.locator('html')).toHaveAttribute('dir', dir);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });
  }

  test('/xx renvoie une erreur 404', async ({ request }) => {
    expect((await request.get('/xx')).status()).toBe(404);
    expect((await request.get('/xx/search')).status()).toBe(404);
  });

  test('un chemin sans langue renvoie une erreur 404', async ({ request }) => {
    expect((await request.get('/search')).status()).toBe(404);
  });

  test("n'envoie aucun cookie avec les pages publiques (elles restent mises en cache)", async ({
    request,
  }) => {
    for (const code of ['fr', 'ar']) {
      const response = await request.get(`/${code}`);
      expect(response.headers()['set-cookie'], code).toBeUndefined();
    }
  });

  test('affiche une page introuvable dans la langue du visiteur, avec le statut 404', async ({
    page,
  }) => {
    const english = await page.goto('/en/inconnue');
    expect(english?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');

    const arabic = await page.goto('/ar/inconnue');
    expect(arabic?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'الصفحة غير موجودة' })).toBeVisible();
  });
});

test.describe('sélecteur de langue', () => {
  test.use({ locale: 'fr-FR' });

  test('nomme chaque langue dans sa propre langue', async ({ page }) => {
    await page.goto('/fr');
    const links = page.getByRole('navigation', { name: 'Langue' }).getByRole('link');

    await expect(links).toHaveText(languages.map((language) => language.name));
    for (const [index, { code }] of languages.entries()) {
      await expect(links.nth(index)).toHaveAttribute('lang', code);
    }
  });

  test('conserve la page courante au changement de langue', async ({ page }) => {
    await page.goto('/fr/search');
    const selector = page.getByRole('navigation', { name: 'Langue' });

    await selector.getByRole('link', { name: 'English' }).click();
    await expect(page).toHaveURL(/\/en\/search$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Language' })
      .getByRole('link', { name: 'العربية' })
      .click();
    await expect(page).toHaveURL(/\/ar\/search$/);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: 'بحث' })).toBeVisible();
  });

  test("conserve aussi l'accueil", async ({ page }) => {
    await page.goto('/fr');

    await page
      .getByRole('navigation', { name: 'Langue' })
      .getByRole('link', { name: 'Español' })
      .click();

    await expect(page).toHaveURL(/\/es$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('mémorise le choix et le réutilise à la prochaine visite de la racine', async ({ page }) => {
    await page.goto('/fr');
    await page
      .getByRole('navigation', { name: 'Langue' })
      .getByRole('link', { name: 'Português' })
      .click();
    await expect(page).toHaveURL(/\/pt$/);

    // Le navigateur est en français, mais le choix mémorisé l'emporte.
    await page.goto('/');
    await expect(page).toHaveURL(/\/pt$/);
  });

  for (const { code } of languages) {
    test(`/${code} ne présente aucune violation d’accessibilité détectable`, async ({ page }) => {
      await page.goto(`/${code}`);
      const results = await new AxeBuilder({ page }).analyze();

      expect(results.violations).toEqual([]);
    });
  }
});

test.describe('redirection depuis la racine', () => {
  const browsers = [
    { accept: 'es-ES', expected: 'es' },
    { accept: 'pt-BR', expected: 'pt' },
    { accept: 'ar-SA', expected: 'ar' },
    { accept: 'en-GB', expected: 'en' },
    { accept: 'fr-FR', expected: 'fr' },
    { accept: 'de-DE', expected: 'fr' }, // langue non prise en charge : français par défaut
  ];

  for (const { accept, expected } of browsers) {
    test.describe(`navigateur en ${accept}`, () => {
      test.use({ locale: accept });

      test(`redirige « / » vers /${expected}`, async ({ page }) => {
        await page.goto('/');

        await expect(page).toHaveURL(new RegExp(`/${expected}$`));
      });
    });
  }

  test.describe('choix mémorisé', () => {
    test.use({ locale: 'en-US' });

    test('le cookie de préférence l’emporte sur la langue du navigateur', async ({
      context,
      page,
      baseURL,
    }) => {
      await context.addCookies([{ name: 'NEXT_LOCALE', value: 'pt', url: baseURL ?? '' }]);

      await page.goto('/');

      await expect(page).toHaveURL(/\/pt$/);
    });

    test('ignore un cookie de préférence piégé et ne quitte jamais le site', async ({
      context,
      page,
      baseURL,
    }) => {
      for (const value of ['//evil.com', 'https://evil.com/', '../../etc/passwd', 'xx']) {
        await context.addCookies([{ name: 'NEXT_LOCALE', value, url: baseURL ?? '' }]);

        await page.goto('/');

        const url = new URL(page.url());
        expect(url.origin, value).toBe(new URL(baseURL ?? '').origin);
        expect(url.pathname, value).toBe('/en');
      }
    });

    test('ne construit jamais la redirection à partir d’un paramètre de requête', async ({
      page,
      baseURL,
    }) => {
      for (const query of ['next=//evil.com', 'redirect=https://evil.com', 'locale=//evil.com']) {
        await page.goto(`/?${query}`);

        expect(new URL(page.url()).origin, query).toBe(new URL(baseURL ?? '').origin);
        expect(new URL(page.url()).pathname, query).toBe('/en');
      }
    });
  });
});
