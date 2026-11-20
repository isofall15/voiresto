import AxeBuilder from '@axe-core/playwright';
import { expect, test, TEST_PASSWORD, uniqueEmail } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import { submitSignUp } from './helpers/signup-flow';

// Accessibilité des pages d'inscription et de vérification, dans un vrai navigateur (contrastes compris, ce que jsdom ne
// mesure pas) : pages vides, formulaire en erreur, et page de vérification avec son message d'erreur. Mobile puis ordinateur,
// français (gauche à droite) puis arabe (droite à gauche).
const admin = adminClient();

for (const locale of ['fr', 'ar']) {
  test(`${locale} : la page d’inscription n’a aucune violation d’accessibilité, vide puis en erreur`, async ({
    page,
  }) => {
    await page.goto(`/${locale}/signup`);
    await expect(page.locator('form button[type="submit"]')).toBeEnabled();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    // Formulaire en erreur : messages, icônes, indicateur de solidité.
    await page.locator('#signup-email').fill('pas-un-email');
    await page.locator('#signup-password').fill('abcdefg');
    await page.locator('#signup-confirm-password').fill('autre');
    await page.locator('#signup-confirm-password').blur();
    await expect(page.locator('[data-strength="weak"]')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  test(`${locale} : la page de vérification n’a aucune violation d’accessibilité, avec et sans inscription en cours`, async ({
    page,
  }) => {
    await page.goto(`/${locale}/verify-email`);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    const email = uniqueEmail('a11y');
    await page.goto(`/${locale}/signup`);
    // Page prête (hydratée) : le bouton d'envoi n'est actif qu'à ce moment.
    await expect(page.locator('form button[type="submit"]')).toBeEnabled();
    await page.locator('#signup-full-name').fill('Awa Diop');
    await page.locator('#signup-email').fill(email);
    await page.locator('#signup-password').fill(TEST_PASSWORD);
    await page.locator('#signup-confirm-password').fill(TEST_PASSWORD);
    await submitSignUp(page);
    await expect(page).toHaveURL(new RegExp(`/${locale}/verify-email$`));
    await expect(page.locator('form button[type="submit"]')).toBeEnabled();

    // Un code incorrect : le message d'erreur du champ est affiché.
    await page.locator('input[autocomplete="one-time-code"]').fill('000000');
    await page.locator('form button[type="submit"]').click();
    // Le message d'erreur du champ (et non l'annonceur de navigation de Next.js, lui aussi de rôle « alert » mais vide).
    await expect(page.locator('[role="alert"]').filter({ hasText: /\S/ }).first()).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    const profile = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (profile.data?.id) await admin.auth.admin.deleteUser(profile.data.id as string);
  });
}
