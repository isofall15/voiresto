import { expect, test } from './helpers/fixtures';
import {
  createAccount,
  deleteCreatedAccounts,
  logIn,
  readProfile,
  suspendAccount,
} from './helpers/accounts';

// Page « Mon profil » (prompt 11), de bout en bout : consultation et modification du nom, du téléphone et de la langue
// préférée, sur les données réelles de la base. Un utilisateur ne modifie que son propre profil : l'attaque (requête de
// l'action rejouée avec l'identifiant d'un autre compte) est éprouvée ici avec de vrais comptes.

test.afterEach(async () => {
  await deleteCreatedAccounts();
});

const dialList = (page: import('@playwright/test').Page) => page.getByLabel('Indicatif du pays');

/** Ouvre « Mon profil » depuis le tableau de bord, comme le ferait l'utilisateur. */
async function openProfile(page: import('@playwright/test').Page): Promise<void> {
  await page.getByRole('link', { name: 'Mon profil' }).click();
  await expect(page).toHaveURL(/\/fr\/dashboard\/profile$/);
  await expect(page.getByRole('heading', { name: 'Mon profil' })).toBeVisible();
  // Le bouton n'est actif qu'une fois la page prête (hydratée) : on ne saisit rien avant.
  await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
}

test.describe('Mon profil : consultation', () => {
  test('affiche le nom, l’adresse e-mail (non modifiable), le pays et le numéro, la langue préférée', async ({
    page,
  }) => {
    const account = await createAccount('profil-lecture', { fullName: 'Awa Diop', phone: '+221771234567' });
    await logIn(page, account);

    await openProfile(page);

    await expect(page.locator('#profile-full-name')).toHaveValue('Awa Diop');
    const email = page.locator('#profile-email');
    await expect(email).toHaveValue(account.email);
    await expect(email).toHaveAttribute('readonly', '');
    await expect(dialList(page)).toHaveValue('SN');
    await expect(page.locator('#profile-phone')).toHaveValue('771234567');
    await expect(page.locator('#profile-preferred-locale')).toHaveValue('fr');
  });

  test('sans téléphone enregistré : pays et numéro vides', async ({ page }) => {
    const account = await createAccount('profil-sans-tel');
    await logIn(page, account);

    await openProfile(page);

    await expect(dialList(page)).toHaveValue('');
    await expect(page.locator('#profile-phone')).toHaveValue('');
  });

  test('le tableau de bord mène à « Mon profil », et « Mon profil » ramène au tableau de bord', async ({
    page,
  }) => {
    const account = await createAccount('profil-navigation');
    await logIn(page, account);

    await openProfile(page);
    await page.getByRole('link', { name: 'Retour au tableau de bord' }).click();

    await expect(page).toHaveURL(/\/fr\/dashboard$/);
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();
  });
});

test.describe('Mon profil : modification', () => {
  test('modifie le nom, le téléphone (autre pays) et la langue : enregistré en base, relu au rechargement et au tableau de bord', async ({
    page,
  }) => {
    const account = await createAccount('profil-ecriture', { phone: '+221771234567' });
    await logIn(page, account);
    await openProfile(page);

    await page.locator('#profile-full-name').fill('Awa Fall');
    await dialList(page).selectOption('CI');
    await page.locator('#profile-phone').fill('07 12 34 56 78');
    await page.locator('#profile-preferred-locale').selectOption('en');
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page.getByText('Vos informations sont enregistrées.')).toBeVisible();
    expect(await readProfile(account.id)).toMatchObject({
      full_name: 'Awa Fall',
      phone: '+2250712345678',
      preferred_locale: 'en',
      email: account.email,
      is_active: true,
    });

    // Rechargement : les données viennent de la base.
    await page.reload();
    await expect(page.locator('#profile-full-name')).toHaveValue('Awa Fall');
    await expect(dialList(page)).toHaveValue('CI');
    await expect(page.locator('#profile-phone')).toHaveValue('0712345678');
    await expect(page.locator('#profile-preferred-locale')).toHaveValue('en');

    // Le nouveau nom s'affiche ailleurs dans l'espace.
    await page.getByRole('link', { name: 'Retour au tableau de bord' }).click();
    await expect(page.getByRole('heading', { name: 'Bienvenue, Awa Fall !' })).toBeVisible();
  });

  test('le téléphone est facultatif : le supprimer l’efface en base', async ({ page }) => {
    const account = await createAccount('profil-sans-numero', { phone: '+221771234567' });
    await logIn(page, account);
    await openProfile(page);

    await page.locator('#profile-phone').fill('');
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page.getByText('Vos informations sont enregistrées.')).toBeVisible();
    expect((await readProfile(account.id)).phone).toBeNull();
  });

  test('nom vide ou numéro invalide : erreurs à l’écran, rien n’est enregistré', async ({ page }) => {
    const account = await createAccount('profil-invalide', { phone: '+221771234567' });
    await logIn(page, account);
    await openProfile(page);

    await page.locator('#profile-full-name').fill('');
    await page.locator('#profile-phone').fill('12');
    await page.getByRole('button', { name: 'Enregistrer' }).click();

    await expect(page.getByText('Ce champ est obligatoire.')).toBeVisible();
    await expect(page.getByText(/Numéro invalide/)).toBeVisible();
    await expect(page.getByText('Vos informations sont enregistrées.')).toHaveCount(0);
    expect(await readProfile(account.id)).toMatchObject({
      full_name: 'Awa Diop',
      phone: '+221771234567',
    });
  });
});

test.describe('Mon profil : un utilisateur ne modifie que son propre profil', () => {
  test('la requête de l’action, rejouée avec l’identifiant d’un autre compte : refusée, l’autre profil est intact', async ({
    page,
    clientIp,
  }) => {
    const victim = await createAccount('profil-victime', { fullName: 'Victime Intacte' });
    const attacker = await createAccount('profil-attaquant', { fullName: 'Awa Diop' });
    await logIn(page, attacker);
    await openProfile(page);

    // Capture de la vraie requête d'enregistrement du navigateur.
    const sent = page.waitForRequest(
      (request) => request.method() === 'POST' && request.headers()['next-action'] !== undefined,
    );
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    const captured = await sent;
    await expect(page.getByText('Vos informations sont enregistrées.')).toBeVisible();

    const replay = async (fields: Record<string, unknown>) => {
      const body = JSON.parse(captured.postData() ?? '[{}]') as [Record<string, unknown>];
      body[0] = { ...body[0], ...fields };
      const response = await page.request.post(captured.url(), {
        headers: {
          'next-action': captured.headers()['next-action'] ?? '',
          'content-type': captured.headers()['content-type'] ?? 'text/plain;charset=UTF-8',
          'x-vercel-forwarded-for': clientIp,
        },
        data: JSON.stringify(body),
      });
      return response.text();
    };

    // Champs qui visent un autre compte ou un état réservé : refusés (schéma strict), rien n'est écrit.
    for (const forged of [
      { id: victim.id, fullName: 'Piraté' },
      { userId: victim.id, fullName: 'Piraté' },
      { email: 'piratage@exemple.test' },
      { isActive: false },
      { role: 'superadmin' },
    ]) {
      expect(await replay(forged), JSON.stringify(Object.keys(forged))).toContain('VALIDATION');
    }
    expect(await readProfile(victim.id)).toMatchObject({
      full_name: 'Victime Intacte',
      email: victim.email,
      is_active: true,
    });

    // Une requête valide ne touche, elle, que le profil de la SESSION.
    await replay({ fullName: 'Awa Modifiée' });
    expect((await readProfile(attacker.id)).full_name).toBe('Awa Modifiée');
    expect((await readProfile(victim.id)).full_name).toBe('Victime Intacte');
  });

  test('sans session, la requête de l’action est refusée : « non authentifié », rien n’est écrit', async ({
    page,
    browser,
    clientIp,
  }) => {
    const account = await createAccount('profil-sans-session', { fullName: 'Awa Intacte' });
    await logIn(page, account);
    await openProfile(page);
    const sent = page.waitForRequest(
      (request) => request.method() === 'POST' && request.headers()['next-action'] !== undefined,
    );
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    const captured = await sent;
    await expect(page.getByText('Vos informations sont enregistrées.')).toBeVisible();

    // Contexte SANS cookie : la même requête, venue d'un visiteur.
    const visitor = await browser.newContext();
    const response = await visitor.request.post(captured.url(), {
      headers: {
        'next-action': captured.headers()['next-action'] ?? '',
        'content-type': captured.headers()['content-type'] ?? 'text/plain;charset=UTF-8',
        'x-vercel-forwarded-for': clientIp,
      },
      data: JSON.stringify([{ fullName: 'Piraté', phone: '', preferredLocale: 'fr' }]),
    });
    await visitor.close();

    // Le proxy redirige un visiteur vers la connexion (aucune session) avant même l'action. La requête suivie jusqu'à la page de
    // connexion est ensuite REFUSÉE par Next.js : 409 « action indisponible » (cette action n'existe pas pour la page de connexion) ou,
    // selon la configuration du routeur, la page statique elle-même (200). Prompt 17 : la réécriture de next.config.ts (premier segment
    // d'adresse inconnu) fait passer ces requêtes par le routage complet, qui répond 409. Dans tous les cas : refus, rien n'est écrit.
    expect([307, 200, 401, 409]).toContain(response.status());
    expect((await readProfile(account.id)).full_name).toBe('Awa Intacte');
  });

  test('compte suspendu pendant la session : l’espace privé n’est plus accessible', async ({ page }) => {
    const account = await createAccount('profil-suspendu');
    await logIn(page, account);
    await openProfile(page);
    await suspendAccount(account.id);

    await page.goto('/fr/dashboard/profile');

    await expect(page.getByRole('heading', { name: 'Mon profil' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toHaveCount(0);
  });
});

test.describe('Mon profil : langues', () => {
  test('la page s’affiche dans chaque langue, sans erreur', async ({ page }) => {
    const account = await createAccount('profil-langues');
    await logIn(page, account);

    for (const [locale, title] of [
      ['en', 'My profile'],
      ['es', 'Mi perfil'],
      ['pt', 'O meu perfil'],
      ['ar', 'ملفي الشخصي'],
    ] as const) {
      await page.goto(`/${locale}/dashboard/profile`);
      await expect(page.getByRole('heading', { name: title }), locale).toBeVisible();
    }
  });
});
