import AxeBuilder from '@axe-core/playwright';
import { createAccount, deleteCreatedAccounts } from './helpers/accounts';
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
    // Après une navigation sans rechargement, Next.js pose le titre de l'onglet après le contenu : il manque pendant quelques
    // centaines de millisecondes (constaté le 05/12/2026). On l'attend avant l'analyse ; un titre absent pour de bon échoue ici.
    await expect(page).toHaveTitle(/\S/);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    const profile = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (profile.data?.id) await admin.auth.admin.deleteUser(profile.data.id as string);
  });
}

// Phase 11 : page de connexion (vide puis en erreur), tableau de bord et « Mon profil » (vides puis en erreur).
for (const locale of ['fr', 'ar']) {
  test(`${locale} : la page de connexion n’a aucune violation d’accessibilité, vide puis en erreur`, async ({
    page,
  }) => {
    await page.goto(`/${locale}/login`);
    await expect(page.locator('form button[type="submit"]')).toBeEnabled();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    // Formulaire en erreur : champs obligatoires, puis identifiants incorrects.
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('#login-email')).toHaveAttribute('aria-invalid', 'true');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.locator('#login-email').fill('personne@exemple.test');
    await page.locator('#login-password').fill('Mauvais-2026-mdp');
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('[role="alert"]').filter({ hasText: /\S/ }).first()).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  test(`${locale} : le tableau de bord et « Mon profil » n’ont aucune violation d’accessibilité`, async ({
    page,
  }) => {
    const account = await createAccount('a11y-prive', { phone: '+221771234567' });
    try {
      await page.goto(`/${locale}/login`);
      await expect(page.locator('form button[type="submit"]')).toBeEnabled();
      await page.locator('#login-email').fill(account.email);
      await page.locator('#login-password').fill(account.password);
      await page.locator('form button[type="submit"]').click();
      await expect(page).toHaveURL(new RegExp(`/${locale}/dashboard$`));
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

      await page.goto(`/${locale}/dashboard/profile`);
      await expect(page.locator('#profile-full-name')).toBeVisible();
      // La page porte deux formulaires depuis la phase 12 (informations et mot de passe) : le bouton visé est celui du profil.
      const profileSubmit = page.locator('form:has(#profile-full-name) button[type="submit"]');
      await expect(profileSubmit).toBeEnabled();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

      // Formulaire en erreur : nom vide.
      await page.locator('#profile-full-name').fill('');
      await profileSubmit.click();
      await expect(page.locator('#profile-full-name')).toHaveAttribute('aria-invalid', 'true');
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    } finally {
      await deleteCreatedAccounts();
    }
  });
}
