import AxeBuilder from '@axe-core/playwright';
import {
  ageSession,
  createAccount,
  deleteCreatedAccounts,
  logIn,
  openLogin,
  submitLogin,
  submitLoginAndWait,
} from './helpers/accounts';
import { expect, test, TEST_PASSWORD } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import {
  NEW_PASSWORD,
  NOTIFICATION_SUBJECT,
  newSessionContext,
  submitPasswordChange,
  waitForMails,
} from './helpers/password-reset';

// Modification du mot de passe depuis « Mon profil » (prompt 12), de bout en bout : vrai navigateur, vrai serveur de production,
// vrai service d'authentification, vraie base, Mailpit pour la notification. Chaque test a ses propres comptes et sa propre adresse
// IP (helpers/fixtures.ts).

const admin = adminClient();
const DAY = 24 * 60 * 60_000;
const INVALID_LOGIN = 'Adresse e-mail ou mot de passe incorrect.';

test.afterEach(async () => {
  await deleteCreatedAccounts();
});

/** Entrées du journal d'audit de ce compte pour cette action. */
async function auditRows(userId: string, action: string) {
  const result = await admin
    .from('audit_logs')
    .select('action, outcome, actor_id, resource_id, ip_hash, before_state, after_state')
    .eq('resource_id', userId)
    .eq('action', action);
  expect(result.error).toBeNull();
  return result.data ?? [];
}

test.describe('« Mon profil » : changer mon mot de passe', () => {
  test('la section « Mot de passe » existe : trois champs, règle rappelée, lien « mot de passe actuel oublié »', async ({
    page,
  }) => {
    const account = await createAccount('profil-section');
    await logIn(page, account);

    await page.goto('/fr/dashboard/profile');

    await expect(page.getByRole('heading', { level: 2, name: 'Mot de passe' })).toBeVisible();
    await expect(page.locator('#change-current-password')).toHaveAttribute(
      'autocomplete',
      'current-password',
    );
    await expect(page.locator('#change-password')).toHaveAttribute('autocomplete', 'new-password');
    await expect(page.locator('#change-confirm-password')).toHaveAttribute(
      'autocomplete',
      'new-password',
    );
    await expect(
      page.getByText('8 caractères au moins, avec une lettre et un chiffre.'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mot de passe actuel oublié' })).toHaveAttribute(
      'href',
      '/fr/forgot-password',
    );
  });

  test('mot de passe actuel INCORRECT : message sous le champ, rien n’est modifié, le refus est consigné', async ({
    page,
    browser,
    clientIp,
  }) => {
    const account = await createAccount('profil-mauvais');
    await logIn(page, account);
    await page.goto('/fr/dashboard/profile');

    await submitPasswordChange(page, { current: 'Mauvais-2026-mdp', password: NEW_PASSWORD });

    await expect(page.getByText('Mot de passe actuel incorrect.')).toBeVisible();
    await expect(page.getByText('Votre mot de passe est changé.')).toHaveCount(0);
    // La saisie est conservée pour corriger.
    await expect(page.locator('#change-password')).toHaveValue(NEW_PASSWORD);
    // Rien n'a changé : l'ancien mot de passe ouvre toujours une session, le nouveau non.
    const other = await newSessionContext(browser, clientIp);
    const otherPage = await other.newPage();
    await openLogin(otherPage);
    await submitLoginAndWait(otherPage, account.email, NEW_PASSWORD);
    await expect(otherPage.getByText(INVALID_LOGIN)).toBeVisible();
    await submitLogin(otherPage, account.email, TEST_PASSWORD);
    await expect(otherPage).toHaveURL(/\/fr\/dashboard$/);
    await other.close();

    const refused = await auditRows(account.id, 'user.password_change_failed');
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ outcome: 'denied', actor_id: account.id });
    expect(await auditRows(account.id, 'user.password_changed')).toHaveLength(0);
    expect(JSON.stringify(refused)).not.toContain('Mauvais-2026-mdp');
  });

  test('changement réussi : confirmation, champs vidés, session conservée, AUTRES sessions révoquées, ancien mot de passe refusé, notification et audit', async ({
    page,
    browser,
    clientIp,
  }) => {
    const account = await createAccount('profil-succes');
    // Un autre appareil est déjà connecté avec l'ancien mot de passe.
    const other = await newSessionContext(browser, clientIp);
    const otherPage = await other.newPage();
    await logIn(otherPage, account);
    await logIn(page, account);
    await page.goto('/fr/dashboard/profile');

    await submitPasswordChange(page, { current: TEST_PASSWORD, password: NEW_PASSWORD });

    await expect(
      page.getByText('Votre mot de passe est changé. Vos autres appareils ont été déconnectés.'),
    ).toBeVisible();
    for (const id of ['#change-current-password', '#change-password', '#change-confirm-password']) {
      await expect(page.locator(id)).toHaveValue('');
    }
    // La session de CE navigateur reste ouverte.
    await page.goto('/fr/dashboard');
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();
    // L'autre appareil est déconnecté.
    await otherPage.goto('/fr/dashboard');
    await expect(otherPage).toHaveURL(/\/fr\/login/);
    await other.close();

    // Notification par e-mail et événement dans le journal d'audit (sans mot de passe ni adresse).
    await waitForMails(account.email, NOTIFICATION_SUBJECT, 1);
    const changed = await auditRows(account.id, 'user.password_changed');
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ outcome: 'success', actor_id: account.id });
    expect(JSON.stringify(changed)).not.toContain(account.email);
    expect(JSON.stringify(changed)).not.toContain(NEW_PASSWORD);

    // Déconnexion : l'ancien mot de passe est refusé, le nouveau accepté.
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    // La déconnexion doit être terminée avant d'ouvrir la page de connexion (sinon la navigation l'interrompt en route).
    await expect(page).toHaveURL(/\/fr\/login$/);
    await openLogin(page);
    await submitLoginAndWait(page, account.email, TEST_PASSWORD);
    await expect(page.getByText(INVALID_LOGIN)).toBeVisible();
    await submitLogin(page, account.email, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
  });

  test('nouveau mot de passe identique à l’actuel, trop court, ou confirmation différente : messages, rien n’est envoyé', async ({
    page,
  }) => {
    const account = await createAccount('profil-regles');
    await logIn(page, account);
    await page.goto('/fr/dashboard/profile');

    await page.locator('#change-current-password').fill(TEST_PASSWORD);
    await page.locator('#change-password').fill(TEST_PASSWORD);
    await page.locator('#change-confirm-password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
    await expect(page.getByText('Choisissez un mot de passe différent de l’ancien.')).toBeVisible();

    await page.locator('#change-password').fill('court');
    await page.locator('#change-confirm-password').fill('autre');
    await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
    await expect(page.getByText('8 caractères au moins.')).toBeVisible();
    await expect(page.getByText('Les deux mots de passe sont différents.')).toBeVisible();

    expect(await auditRows(account.id, 'user.password_change_failed')).toHaveLength(0);
    expect(await auditRows(account.id, 'user.password_changed')).toHaveLength(0);
  });

  test('cinq essais par compte : le sixième est refusé MÊME avec le bon mot de passe actuel, et le mot de passe n’a pas changé', async ({
    page,
    browser,
    clientIp,
  }) => {
    const account = await createAccount('profil-limite');
    await logIn(page, account);
    await page.goto('/fr/dashboard/profile');

    for (let i = 0; i < 5; i++) {
      await submitPasswordChange(page, {
        current: `Mauvais-${i}-2026-mdp`,
        password: NEW_PASSWORD,
      });
      await expect(page.getByText('Mot de passe actuel incorrect.')).toBeVisible();
    }
    await submitPasswordChange(page, { current: TEST_PASSWORD, password: NEW_PASSWORD });

    await expect(page.getByText(/Trop de tentatives\. Réessayez dans \d+ min\./)).toBeVisible();
    await expect(page.getByText('Votre mot de passe est changé.')).toHaveCount(0);
    expect(await auditRows(account.id, 'user.password_changed')).toHaveLength(0);
    // Le mot de passe d'origine fonctionne toujours.
    const other = await newSessionContext(browser, clientIp);
    const otherPage = await other.newPage();
    await openLogin(otherPage);
    await submitLogin(otherPage, account.email, TEST_PASSWORD);
    await expect(otherPage).toHaveURL(/\/fr\/dashboard$/);
    await other.close();
  });

  test('session expirée : la modification est refusée et le mot de passe n’a pas changé', async ({
    page,
    context,
    browser,
    clientIp,
  }) => {
    const account = await createAccount('profil-expire');
    await logIn(page, account);
    await page.goto('/fr/dashboard/profile');
    await ageSession(context, 8 * DAY);

    await submitPasswordChange(page, { current: TEST_PASSWORD, password: NEW_PASSWORD });

    await expect(page.getByText('Votre mot de passe est changé.')).toHaveCount(0);
    // L'alerte de la section seulement : Next.js ajoute à la page son propre élément de rôle « alert » (annonce de
    // navigation), vide, qui pouvait satisfaire la vérification avant même la réponse.
    await expect(page.getByRole('region', { name: 'Mot de passe' }).getByRole('alert')).toBeVisible();
    expect(await auditRows(account.id, 'user.password_changed')).toHaveLength(0);
    const other = await newSessionContext(browser, clientIp);
    const otherPage = await other.newPage();
    await openLogin(otherPage);
    await submitLogin(otherPage, account.email, TEST_PASSWORD);
    await expect(otherPage).toHaveURL(/\/fr\/dashboard$/);
    await other.close();
  });

  for (const locale of ['fr', 'ar']) {
    test(`${locale} : la page « Mon profil » avec la section « Mot de passe » n’a aucune violation d’accessibilité, vide puis en erreur`, async ({
      page,
    }) => {
      const account = await createAccount(`profil-a11y-${locale}`);
      // Connexion par la page française (ses libellés servent aux aides de test) ; la session vaut pour toutes les langues.
      await logIn(page, account);
      await page.goto(`/${locale}/dashboard/profile`);
      await expect(page.locator('#change-password')).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

      await page.locator('#change-current-password').fill('x');
      await page.locator('#change-password').fill('court');
      await page.locator('#change-confirm-password').fill('autre');
      await page.locator('#change-confirm-password').blur();
      await page.locator('#change-confirm-password').press('Enter');
      await expect(page.locator('#change-password[aria-invalid="true"]')).toBeVisible();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });
  }
});
