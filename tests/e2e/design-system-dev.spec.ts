import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Serveur de développement (npm run dev, port 3101) : la page de démonstration du design system
// répond. Ce fichier ne tourne que dans le projet « dev » de playwright.config.ts.
test.describe('page /design-system en développement', () => {
  // Le serveur de développement compile la page à la première visite : des visites simultanées sur un
  // cache vide peuvent provoquer une erreur 500 passagère. Les tests s'enchaînent donc un par un.
  test.describe.configure({ mode: 'serial' });

  test('répond 200 et affiche toutes les sections', async ({ page }) => {
    const response = await page.goto('/fr/design-system');

    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Design system Voiresto' }),
    ).toBeVisible();
    for (const section of [
      'Palette',
      'Typographie',
      'Rayons et ombre',
      'Boutons',
      'Champs de formulaire',
      'Retours à l’utilisateur',
      'Cartes et images',
      'Pictogrammes',
      'Fenêtre modale',
      'Logo',
      'Mise en page',
    ]) {
      await expect(page.getByRole('heading', { level: 2, name: section })).toBeVisible();
    }
    // Les quatre variantes du logo (et ses tailles) sont réellement chargées.
    const logos = page.getByRole('region', { name: 'Logo' }).getByAltText('Voiresto');
    await expect(logos).toHaveCount(8);
    // Les images sont chargées en différé : on les fait défiler à l'écran avant de les contrôler.
    for (let index = 0; index < 8; index++) await logos.nth(index).scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        logos.evaluateAll(
          (images) =>
            images.filter(
              (image) =>
                !(image as HTMLImageElement).complete ||
                (image as HTMLImageElement).naturalWidth === 0,
            ).length,
        ),
      )
      .toBe(0);
  });

  test('ne présente aucune violation d’accessibilité, contrastes compris', async ({ page }) => {
    await page.goto('/fr/design-system');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Le bandeau de développement de Next.js n'appartient pas à l'application.
    const results = await new AxeBuilder({ page }).exclude('nextjs-portal').analyze();

    expect(results.violations).toEqual([]);
  });

  test('ouvre et ferme la fenêtre modale', async ({ page }) => {
    await page.goto('/fr/design-system');

    await page.getByRole('button', { name: 'Ouvrir la fenêtre' }).click();
    const dialog = page.getByRole('dialog', { name: 'Supprimer cette fiche ?' });
    await expect(dialog).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('ne déborde pas horizontalement, dès 360 px de large (français et arabe)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });

    for (const locale of ['fr', 'ar']) {
      await page.goto(`/${locale}/design-system`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, locale).toBeLessThanOrEqual(0);
    }
  });
});
