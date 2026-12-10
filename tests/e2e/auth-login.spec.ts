import { expect, test } from './helpers/fixtures';
import {
  ageSession,
  createAccount,
  deleteAccountByEmail,
  deleteCreatedAccounts,
  logIn,
  openLogin,
  readActivity,
  submitLogin,
  submitLoginAndWait,
  supabaseSessionCookies,
  suspendAccount,
} from './helpers/accounts';
import { adminClient, mailCount, waitForCode } from './helpers/local-stack';
import { resendCode } from './helpers/signup-flow';
import { MIN_FAILED_LOGIN_MS } from '../../src/features/auth/services/response-timing';

// Connexion, déconnexion, protection des espaces privés et expiration des sessions (prompt 11), de bout en bout : vrai
// navigateur, vrai serveur de production, vrai service d'authentification, base réelle. Chaque test a ses propres comptes et sa
// propre adresse IP (voir helpers/fixtures.ts : les limites de tentatives ne se partagent jamais entre tests).

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SERVER_ORIGIN = 'http://localhost:3100';
const INVALID = 'Adresse e-mail ou mot de passe incorrect.';

test.afterEach(async () => {
  await deleteCreatedAccounts();
});

test.describe('connexion', () => {
  test('connexion réussie : tableau de bord ouvert, cookies de session réservés au serveur', async ({
    page,
    context,
  }) => {
    const account = await createAccount('connexion');

    await logIn(page, account);

    // Les deux cookies de session sont posés par le serveur : « httpOnly » (le JavaScript de la page ne les voit pas),
    // « SameSite=Lax », chemin « / » ; « Secure » seulement hors local (ici HTTP).
    const sessionCookies = await supabaseSessionCookies(context);
    expect(sessionCookies.length).toBeGreaterThan(0);
    for (const cookie of sessionCookies) {
      expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/', secure: false });
    }
    const activityCookie = (await context.cookies()).find((c) => c.name === 'nearesto_session_activity');
    expect(activityCookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(await readActivity(context)).toMatchObject({
      userId: account.id,
      idleLimitSeconds: 7 * 24 * 60 * 60,
    });
    expect(await page.evaluate(() => document.cookie)).not.toMatch(/sb-|nearesto_session/);
  });

  test('la page privée est servie sans mise en cache (le bouton « retour » ne la réaffiche pas)', async ({
    page,
  }) => {
    const account = await createAccount('sans-cache');
    await openLogin(page);
    await submitLogin(page, account.email, account.password);

    const response = await page.waitForResponse(
      (candidate) => candidate.url().endsWith('/fr/dashboard') && candidate.request().resourceType() === 'document',
    );

    expect(response.headers()['cache-control']).toBe('private, no-store');
  });

  test('mauvais mot de passe : un message unique, l’adresse est conservée, le mot de passe est vidé', async ({
    page,
    context,
  }) => {
    const account = await createAccount('mauvais-mdp');

    await openLogin(page);
    await submitLoginAndWait(page, account.email, 'Mauvais-2026-mdp');

    await expect(page.getByText(INVALID)).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/login$/);
    await expect(page.locator('#login-email')).toHaveValue(account.email);
    await expect(page.locator('#login-password')).toHaveValue('');
    expect(await supabaseSessionCookies(context)).toHaveLength(0);
  });

  test('compte inexistant : exactement le même message (rien ne révèle si le compte existe)', async ({
    page,
  }) => {
    const account = await createAccount('existant');
    await openLogin(page);

    await submitLoginAndWait(page, account.email, 'Mauvais-2026-mdp');
    const wrongPassword = await page.getByText(INVALID).innerText();
    await submitLoginAndWait(page, 'personne-ne-connait@exemple.test', 'Mauvais-2026-mdp');
    await expect(page.getByText(INVALID)).toBeVisible();
    const unknownAccount = await page.getByText(INVALID).innerText();

    expect(unknownAccount).toBe(wrongPassword);
    await expect(page).toHaveURL(/\/fr\/login$/);
  });

  test('F8 : adresse inconnue et mauvais mot de passe attendent la même durée minimale (aucun indice de durée)', async ({
    page,
  }) => {
    const account = await createAccount('duree-minimale');
    await openLogin(page);

    // Durée de la requête de l'action serveur, mesurée par le navigateur (début de la requête, dernier octet reçu). Avant la
    // correction : ≈ 45 à 60 ms pour une adresse inconnue, ≈ 110 à 150 ms pour un compte existant (rapport d'attaque, F8).
    const durations: number[] = [];
    for (const email of [account.email, 'personne-ne-connait-duree@exemple.test']) {
      const answered = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' && response.request().headers()['next-action'] !== undefined,
      );
      await submitLogin(page, email, 'Mauvais-2026-mdp');
      const response = await answered;
      await response.finished();
      durations.push(response.request().timing().responseEnd);
      await expect(page.getByText(INVALID)).toBeVisible();
    }

    for (const duration of durations) {
      expect(duration).toBeGreaterThan(0); // -1 : mesure indisponible
      // Petite marge : les horloges du serveur et du navigateur ne sont pas synchronisées à la milliseconde.
      expect(duration).toBeGreaterThanOrEqual(MIN_FAILED_LOGIN_MS - 40);
    }
  });

  test('blocage à la sixième tentative : le temps restant s’affiche, même avec le bon mot de passe', async ({
    page,
    context,
  }) => {
    const account = await createAccount('blocage-connexion');
    await openLogin(page);

    for (let attempt = 1; attempt <= 5; attempt++) {
      await submitLoginAndWait(page, account.email, `Mauvais-2026-${attempt}`);
      await expect(page.getByText(INVALID)).toBeVisible();
    }
    // Sixième tentative, avec le BON mot de passe : refusée. Le déblocage après quinze minutes est éprouvé par les tests
    // unitaires (horloge simulée) : un parcours ne peut pas attendre quinze minutes.
    await submitLoginAndWait(page, account.email, account.password);

    await expect(page.getByText(/Trop de tentatives\. Réessayez dans \d+ min\./)).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/login$/);
    expect(await supabaseSessionCookies(context)).toHaveLength(0);
  });

  test('compte suspendu : message dédié, aucune session ne reste ouverte', async ({ page, context }) => {
    const account = await createAccount('suspendu');
    await suspendAccount(account.id);

    await openLogin(page);
    await submitLoginAndWait(page, account.email, account.password);

    await expect(page.getByText('Ce compte est suspendu. Contactez l’assistance.')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/login$/);
    expect(await supabaseSessionCookies(context)).toHaveLength(0);
    expect(await readActivity(context)).toBeNull();
  });

  test('adresse pas encore vérifiée : la vérification s’ouvre, le renvoi du code est proposé, puis la connexion aboutit', async ({
    page,
  }) => {
    const account = await createAccount('non-verifie', { confirmed: false });

    await openLogin(page);
    await submitLogin(page, account.email, account.password);

    await expect(page).toHaveURL(/\/fr\/verify-email\?from=login$/);
    await expect(page.getByText(/Votre adresse e-mail n’est pas encore vérifiée/)).toBeVisible();
    await expect(page.getByText(/e\*\*\*@exemple\.test/)).toBeVisible();
    // Se connecter n'envoie aucun code : c'est à l'utilisateur de le demander (le renvoi est possible tout de suite).
    expect(await mailCount(account.email)).toBe(0);
    await expect(page.getByRole('button', { name: 'Renvoyer le code' })).toBeEnabled();

    await resendCode(page);
    const code = await waitForCode(account.email);
    await page.getByLabel('Code de vérification').fill(code);
    await page.getByRole('button', { name: 'Valider' }).click();

    await expect(page).toHaveURL(/\/fr\/dashboard$/);
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();
  });

  test('formulaire incomplet : erreurs à l’écran, aucun envoi', async ({ page }) => {
    await openLogin(page);

    await page.getByRole('button', { name: 'Se connecter' }).click();

    await expect(page.getByText('Ce champ est obligatoire.').first()).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/login$/);
  });
});

test.describe('protection des espaces privés et adresse de retour', () => {
  test('accès direct à une page privée sans session : redirection vers la connexion avec returnTo', async ({
    page,
  }) => {
    await page.goto('/fr/dashboard/profile');
    await expect(page).toHaveURL(/\/fr\/login\?returnTo=%2Ffr%2Fdashboard%2Fprofile$/);

    await page.goto('/fr/dashboard');
    await expect(page).toHaveURL(/\/fr\/login\?returnTo=%2Ffr%2Fdashboard$/);
  });

  test('returnTo : après la connexion, retour à la page demandée', async ({ page }) => {
    const account = await createAccount('retour');

    await page.goto('/fr/dashboard/profile');
    await expect(page).toHaveURL(/\/fr\/login\?returnTo=/);
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeEnabled();
    await submitLogin(page, account.email, account.password);

    await expect(page).toHaveURL(/\/fr\/dashboard\/profile$/);
    await expect(page.getByRole('heading', { name: 'Mon profil' })).toBeVisible();
  });

  for (const attack of [
    '//evil.example/fr/dashboard',
    'https://evil.example',
    'javascript:alert(1)',
    '/fr/dashboard/../login',
    '/\\evil.example',
    'http://localhost:3100@evil.example/',
  ]) {
    test(`ouverture de redirection : returnTo « ${attack} » n’emmène nulle part ailleurs que sur le tableau de bord`, async ({
      page,
    }) => {
      const account = await createAccount('redirection');

      await openLogin(page, `/fr/login?returnTo=${encodeURIComponent(attack)}`);
      await submitLogin(page, account.email, account.password);

      await expect(page).toHaveURL(/\/fr\/dashboard$/);
      expect(new URL(page.url()).origin).toBe(SERVER_ORIGIN);
    });
  }

  test('connecté, la connexion et l’inscription redirigent vers le tableau de bord, dans chaque langue', async ({
    page,
  }) => {
    const account = await createAccount('deja-connecte');
    await logIn(page, account);

    for (const [path, target] of [
      ['/fr/login', '/fr/dashboard'],
      ['/fr/signup', '/fr/dashboard'],
      ['/en/login', '/en/dashboard'],
      ['/ar/signup', '/ar/dashboard'],
    ] as const) {
      await page.goto(path);
      await expect(page, path).toHaveURL(new RegExp(`${target}$`));
    }
  });

  test('visiteur anonyme : la connexion et l’inscription restent des pages statiques, sans aucun cookie', async ({
    request,
  }) => {
    for (const path of ['/fr/login', '/fr/signup', '/en/login', '/ar/signup', '/pt/login']) {
      const response = await request.get(path, { maxRedirects: 0 });

      expect(response.status(), path).toBe(200);
      expect(response.headers()['set-cookie'], path).toBeUndefined();
    }
  });
});

test.describe('déconnexion', () => {
  test('déconnexion : session révoquée côté serveur, cookies retirés, le bouton « retour » n’affiche plus la page privée', async ({
    page,
    context,
    browser,
  }) => {
    const account = await createAccount('deconnexion');
    await logIn(page, account);
    // Copie des cookies de la session ouverte : un voleur de session les rejouerait.
    const stolen = await context.storageState();

    await page.getByRole('button', { name: 'Se déconnecter' }).click();

    await expect(page).toHaveURL(/\/fr\/login$/);
    expect(await supabaseSessionCookies(context)).toHaveLength(0);
    expect(await readActivity(context)).toBeNull();

    // Bouton « retour » : la page privée n'est pas réaffichée (aucun cache : le serveur redirige vers la connexion).
    await page.goBack();
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toHaveCount(0);
    await expect(page).toHaveURL(/\/fr\/login/);

    // La session est RÉVOQUÉE chez le service d'authentification : rejouer les anciens cookies ne rouvre rien.
    const replay = await browser.newContext({ storageState: stolen });
    const replayPage = await replay.newPage();
    await replayPage.goto(`${SERVER_ORIGIN}/fr/dashboard`);
    await expect(replayPage).toHaveURL(/\/fr\/login/);
    await expect(replayPage.getByRole('heading', { name: /Bienvenue/ })).toHaveCount(0);
    await replay.close();
  });

  test('après la déconnexion, une page privée demandée directement redirige vers la connexion', async ({
    page,
  }) => {
    const account = await createAccount('apres-deconnexion');
    await logIn(page, account);
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/fr\/login$/);

    await page.goto('/fr/dashboard/profile');

    await expect(page).toHaveURL(/\/fr\/login\?returnTo=%2Ffr%2Fdashboard%2Fprofile$/);
  });
});

test.describe('expiration des sessions', () => {
  test('restaurateur : valable après 6 jours d’inactivité, l’activité est renouvelée', async ({
    page,
    context,
  }) => {
    const account = await createAccount('six-jours');
    await logIn(page, account);
    await ageSession(context, 6 * DAY);
    const before = Date.now();

    await page.goto('/fr/dashboard');

    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();
    expect((await readActivity(context))?.lastActivity).toBeGreaterThanOrEqual(before - MINUTE);
  });

  test('restaurateur : après 7 jours d’inactivité, retour à la connexion avec « session expirée », cookies retirés, puis retour à la page demandée', async ({
    page,
    context,
  }) => {
    const account = await createAccount('huit-jours');
    await logIn(page, account);
    await ageSession(context, 8 * DAY);

    await page.goto('/fr/dashboard/profile');

    await expect(page).toHaveURL(
      /\/fr\/login\?returnTo=%2Ffr%2Fdashboard%2Fprofile&reason=expired$/,
    );
    await expect(page.getByText('Votre session a expiré. Connectez-vous de nouveau.')).toBeVisible();
    expect(await supabaseSessionCookies(context)).toHaveLength(0);
    expect(await readActivity(context)).toBeNull();

    // Reconnexion : retour à la page demandée.
    await expect(page.getByRole('button', { name: 'Se connecter' })).toBeEnabled();
    await submitLogin(page, account.email, account.password);
    await expect(page).toHaveURL(/\/fr\/dashboard\/profile$/);
  });

  test('administrateur : 30 minutes d’inactivité au plus', async ({ page, context }) => {
    const account = await createAccount('admin-session', { role: 'admin' });
    await logIn(page, account);
    expect((await readActivity(context))?.idleLimitSeconds).toBe(30 * 60);

    await ageSession(context, 29 * MINUTE);
    await page.goto('/fr/dashboard');
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();

    await ageSession(context, 31 * MINUTE);
    await page.goto('/fr/dashboard');

    await expect(page).toHaveURL(/\/fr\/login\?returnTo=%2Ffr%2Fdashboard&reason=expired$/);
    await expect(page.getByText('Votre session a expiré. Connectez-vous de nouveau.')).toBeVisible();
  });

  test('durée absolue maximale : une session active mais ouverte il y a plus de 30 jours expire', async ({
    page,
    context,
  }) => {
    const account = await createAccount('absolue');
    await logIn(page, account);
    await ageSession(context, MINUTE, { startedAgoMs: 31 * DAY });

    await page.goto('/fr/dashboard');

    await expect(page).toHaveURL(/\/fr\/login\?.*reason=expired$/);
  });

  test('un restaurateur promu administrateur doit se reconnecter (la limite de 30 minutes se règle à la connexion)', async ({
    page,
  }) => {
    const account = await createAccount('promu');
    await logIn(page, account);
    const admin = adminClient();
    expect((await admin.from('user_roles').delete().eq('user_id', account.id)).error).toBeNull();
    expect((await admin.from('user_roles').insert({ user_id: account.id, role: 'admin' })).error).toBeNull();

    await page.goto('/fr/dashboard');

    await expect(page).toHaveURL(/\/fr\/login\?.*reason=expired$/);
    // Sans activité renouvelée par erreur : la session ne « ressuscite » pas en revisitant la page.
    await page.goto('/fr/dashboard');
    await expect(page).toHaveURL(/\/fr\/login\?/);
  });

  test('cookie d’activité falsifié (limite d’inactivité allongée) : session refusée', async ({
    page,
    context,
  }) => {
    const account = await createAccount('falsifie');
    await logIn(page, account);
    const cookies = await context.cookies();
    const activity = cookies.find((cookie) => cookie.name === 'nearesto_session_activity');
    expect(activity).toBeDefined();
    // Même charge utile modifiée, signature d'origine : la signature ne correspond plus.
    const [payload, signature] = (activity?.value ?? '').split('.') as [string, string];
    const forged = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, number>;
    forged.i = 365 * 24 * 60 * 60;
    const forgedValue = `${Buffer.from(JSON.stringify(forged), 'utf8').toString('base64url')}.${signature}`;
    await context.addCookies([
      { ...activity!, value: forgedValue, sameSite: 'Lax', expires: undefined as unknown as number },
    ]);

    await page.goto('/fr/dashboard');

    await expect(page).toHaveURL(/\/fr\/login\?.*reason=expired$/);
  });
});

test.describe('parcours complet', () => {
  test('inscription, vérification, déconnexion, connexion, modification du profil, puis déconnexion', async ({
    page,
  }) => {
    const email = `e2e-complet-${Date.now().toString(36)}@exemple.test`;
    try {
      await page.goto('/fr/signup');
      await expect(page.getByRole('button', { name: 'Créer mon compte' })).toBeEnabled();
      await page.locator('#signup-full-name').fill('Awa Diop');
      await page.locator('#signup-email').fill(email);
      await page.locator('#signup-password').fill('Essai-Parcours-2026');
      await page.locator('#signup-confirm-password').fill('Essai-Parcours-2026');
      const { submitSignUp } = await import('./helpers/signup-flow');
      await submitSignUp(page);
      await expect(page).toHaveURL(/\/fr\/verify-email$/);
      await page.getByLabel('Code de vérification').fill(await waitForCode(email));
      await page.getByRole('button', { name: 'Valider' }).click();
      await expect(page).toHaveURL(/\/fr\/dashboard$/);
      await expect(page.getByRole('heading', { name: 'Bienvenue, Awa Diop !' })).toBeVisible();

      await page.getByRole('button', { name: 'Se déconnecter' }).click();
      await expect(page).toHaveURL(/\/fr\/login$/);

      await expect(page.getByRole('button', { name: 'Se connecter' })).toBeEnabled();
      await submitLogin(page, email, 'Essai-Parcours-2026');
      await expect(page).toHaveURL(/\/fr\/dashboard$/);
      await expect(page.getByRole('heading', { name: 'Bienvenue, Awa Diop !' })).toBeVisible();

      // Modification du profil, relue sur le tableau de bord (le critère d'acceptation couvre aussi « Mon profil »).
      await page.getByRole('link', { name: 'Mon profil' }).click();
      await expect(page).toHaveURL(/\/fr\/dashboard\/profile$/);
      await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
      await page.locator('#profile-full-name').fill('Awa Fall');
      await page.getByRole('button', { name: 'Enregistrer' }).click();
      await expect(page.getByText('Vos informations sont enregistrées.')).toBeVisible();
      await page.getByRole('link', { name: 'Retour au tableau de bord' }).click();
      await expect(page.getByRole('heading', { name: 'Bienvenue, Awa Fall !' })).toBeVisible();

      await page.getByRole('button', { name: 'Se déconnecter' }).click();
      await expect(page).toHaveURL(/\/fr\/login$/);
    } finally {
      await deleteAccountByEmail(email);
    }
  });
});
