import { expect, test } from '@playwright/test';

// Serveur de production (npm run build puis npm run start) : la page de démonstration du design
// system n'existe pas. Son pendant en développement est dans design-system-dev.spec.ts.
const locales = ['fr', 'en', 'es', 'pt', 'ar'] as const;

test.describe('page /design-system en production', () => {
  for (const locale of locales) {
    test(`/${locale}/design-system renvoie une erreur 404`, async ({ request }) => {
      const response = await request.get(`/${locale}/design-system`);

      expect(response.status()).toBe(404);
      // Aucun contenu de la page de démonstration ne doit fuiter dans la réponse.
      const body = await response.text();
      expect(body).not.toContain('Design system Voiresto');
      expect(body).not.toContain('ds-palette');
    });
  }

  test('affiche la page introuvable de la langue du visiteur, avec le statut 404', async ({
    page,
  }) => {
    const response = await page.goto('/en/design-system');

    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});
