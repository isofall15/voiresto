import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('pages légales', () => {
  test.use({ locale: 'fr-FR' });

  const pages = [
    { link: 'Confidentialité', heading: 'Politique de confidentialité', path: 'privacy' },
    { link: 'Conditions d’utilisation', heading: 'Conditions d’utilisation', path: 'terms' },
    { link: 'Mentions légales', heading: 'Mentions légales', path: 'legal-notice' },
  ];

  for (const { link, heading, path } of pages) {
    test(`le pied de page mène à « ${heading} », sans violation d’accessibilité`, async ({ page }) => {
      await page.goto('/fr');
      await page.getByRole('contentinfo').getByRole('link', { name: link }).click();

      await expect(page).toHaveURL(new RegExp(`/fr/${path}$`));
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });
  }

  test('en arabe, la page se lit de droite à gauche et nomme l’éditeur', async ({ page }) => {
    await page.goto('/ar/legal-notice');

    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('main')).toContainText('Ismaila FALL');
  });

  test('sous l’inscription, les conditions s’ouvrent dans un nouvel onglet et la page reste ouverte', async ({
    page,
    context,
  }) => {
    await page.goto('/fr/signup');
    const opened = context.waitForEvent('page');
    await page.getByRole('main').getByRole('link', { name: 'conditions d’utilisation' }).click();
    const terms = await opened;

    await expect(terms.getByRole('heading', { level: 1, name: 'Conditions d’utilisation' })).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/signup$/);
  });
});
