import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  createAccount,
  deleteCreatedAccounts,
  logIn,
  openLogin,
  readActivity,
  submitLogin,
  submitLoginAndWait,
  supabaseSessionCookies,
} from './helpers/accounts';
import { expect, test, TEST_PASSWORD, uniqueEmail } from './helpers/fixtures';
import { adminClient, ageRecoveryCodeInDatabase } from './helpers/local-stack';
import {
  NEW_PASSWORD,
  NOTIFICATION_SUBJECT,
  RESET_SUBJECT,
  SPENT_TOKEN,
  expectDashboardOpen,
  expectNoResetMail,
  newSessionContext,
  openForgotPassword,
  readPendingResetCookie,
  requestReset,
  setPendingResetCookie,
  solveTurnstile,
  stubTurnstile,
  submitCode,
  submitNewPassword,
  turnstileRenders,
  settledMailCount,
  waitForMails,
  waitForSettledMails,
  waitForResetCode,
} from './helpers/password-reset';

// Récupération du mot de passe (prompt 12), de bout en bout : vrai navigateur, vrai serveur de production, vrai service
// d'authentification, vraie base, Mailpit pour les e-mails. Le faux service de validation de Cloudflare et le faux widget remplacent
// Cloudflare (aucun réseau). Chaque test a ses propres comptes et sa propre adresse IP (helpers/fixtures.ts). Le délai minimal
// entre deux demandes est de 2 secondes pour ces tests (playwright.config.ts : 60 par défaut) : les pauses ci-dessous le dépassent.

const admin = adminClient();
const SERVER_LOG = join(process.cwd(), 'node_modules', '.cache', 'e2e-server.log');
/** Pause qui dépasse le délai minimal de 2 secondes entre deux demandes. */
const PAUSE_MS = 2300;
const INVALID_LOGIN = 'Adresse e-mail ou mot de passe incorrect.';

test.afterEach(async () => {
  await deleteCreatedAccounts();
});

test.describe('page « mot de passe oublié »', () => {
  test('un seul champ, aucun script de Cloudflare au chargement, lien de retour à la connexion', async ({
    page,
  }) => {
    const { requests } = await stubTurnstile(page);

    await openForgotPassword(page);

    await expect(
      page.getByRole('heading', { level: 1, name: 'Mot de passe oublié' }),
    ).toBeVisible();
    await expect(page.getByLabel('Adresse e-mail')).toBeVisible();
    // Un seul champ pour une personne (et pour un lecteur d'écran) : le champ piège existe mais est caché de l'arbre d'accessibilité.
    await expect(page.getByRole('textbox')).toHaveCount(1);
    const trap = page.locator('input[name="website"]');
    await expect(trap).toHaveAttribute('tabindex', '-1');
    await expect(trap).toHaveAttribute('autocomplete', 'off');
    expect(await trap.evaluate((node) => node.closest('[aria-hidden="true"]') !== null)).toBe(true);
    // Chargement différé : rien n'est demandé à Cloudflare tant que le serveur n'exige pas le défi.
    expect(requests).toEqual([]);
    await expect(page.getByRole('link', { name: 'Retour à la connexion' })).toHaveAttribute(
      'href',
      '/fr/login',
    );
  });

  test('la connexion, la vérification et « Mon profil » mènent à « mot de passe oublié »', async ({
    page,
  }) => {
    const account = await createAccount('liens');

    await openLogin(page);
    await page.getByRole('link', { name: 'Mot de passe oublié' }).click();
    await expect(page).toHaveURL(/\/fr\/forgot-password$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Mot de passe oublié' }),
    ).toBeVisible();

    await logIn(page, account);
    await page.goto('/fr/dashboard/profile');
    // Connecté, la page « mot de passe oublié » reste accessible (aucune redirection vers le tableau de bord).
    await page.getByRole('link', { name: 'Mot de passe actuel oublié' }).click();
    await expect(page).toHaveURL(/\/fr\/forgot-password$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Mot de passe oublié' }),
    ).toBeVisible();
  });

  test('adresse invalide ou vide : message à l’écran, aucune demande envoyée', async ({ page }) => {
    await openForgotPassword(page);

    await page.getByRole('button', { name: 'Recevoir le code' }).click();
    await expect(page.getByText('Ce champ est obligatoire.')).toBeVisible();

    await page.locator('#forgot-email').fill('pas-une-adresse');
    await page.getByRole('button', { name: 'Recevoir le code' }).click();
    await expect(page.getByText(/Adresse e-mail invalide/)).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/forgot-password$/);
  });
});

test.describe('demande d’un code : réponse uniforme et protections', () => {
  test('compte existant et compte inexistant : réponses indiscernables (même réponse du serveur, même page), seul le compte existant reçoit un code', async ({
    page,
    context,
  }) => {
    const account = await createAccount('reset-existant');
    const unknown = uniqueEmail('reset-inconnu');

    const existingResponse = await requestReset(page, account.email);
    const existingPage = await page.locator('main').innerText();
    const existingCookie = await readPendingResetCookie(context);

    const unknownResponse = await requestReset(page, unknown);
    const unknownPage = await page.locator('main').innerText();
    const unknownCookie = await readPendingResetCookie(context);

    expect(unknownResponse).toBe(existingResponse);
    expect(existingResponse).toBe('{"ok":true,"data":{"status":"sent"}}');
    expect(unknownPage).toBe(existingPage);
    expect(unknownPage).toContain('Si un compte existe avec l’adresse');
    // Même cookie signé, mêmes attributs : rien n'indique l'existence du compte.
    expect(unknownCookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect({ ...unknownCookie, value: '', expires: 0 }).toEqual({
      ...existingCookie,
      value: '',
      expires: 0,
    });
    // Le compte existant reçoit un code ; l'adresse inconnue n'en reçoit aucun.
    await waitForResetCode(account.email);
    await expectNoResetMail(unknown);
  });

  test('champ piège rempli : même réponse, AUCUN e-mail, et la demande suivante n’en souffre pas', async ({
    page,
  }) => {
    const account = await createAccount('reset-piege');
    await openForgotPassword(page);
    await page.locator('#forgot-email').fill(account.email);
    await page.locator('input[name="website"]').fill('http://spam.example', { force: true });
    await page.getByRole('button', { name: 'Recevoir le code' }).click();

    // Réponse uniforme : la page de saisie du code s'ouvre comme pour une demande normale.
    await expect(page).toHaveURL(/\/fr\/reset-password$/);
    await expect(page.getByText('Si un compte existe avec l’adresse')).toBeVisible();
    await expectNoResetMail(account.email);

    // La demande suivante, sans champ piège, aboutit : le robot n'a consommé aucune des tentatives de l'adresse.
    await requestReset(page, account.email);
    await waitForResetCode(account.email);
  });

  test('délai minimal : deux demandes simultanées (deux onglets) : une seule part, l’autre est refusée avec le temps d’attente, puis passe une fois le délai écoulé', async ({
    page,
    context,
  }) => {
    const account = await createAccount('reset-delai');
    const second = await context.newPage();
    await stubTurnstile(page);
    await stubTurnstile(second);
    await openForgotPassword(page);
    await second.goto('/fr/forgot-password');
    await expect(second.getByRole('button', { name: 'Recevoir le code' })).toBeEnabled();
    await page.locator('#forgot-email').fill(account.email);
    await second.locator('#forgot-email').fill(account.email);

    // Deux envois au même instant : le serveur les traite l'un après l'autre, le second arrive avant la fin du délai minimal.
    await Promise.all([
      page.getByRole('button', { name: 'Recevoir le code' }).click(),
      second.getByRole('button', { name: 'Recevoir le code' }).click(),
    ]);
    const blocked = await Promise.race([
      page
        .getByText(/Trop de tentatives\. Réessayez dans \d+ s\./)
        .waitFor()
        .then(() => page),
      second
        .getByText(/Trop de tentatives\. Réessayez dans \d+ s\./)
        .waitFor()
        .then(() => second),
    ]);
    const accepted = blocked === page ? second : page;
    await expect(accepted).toHaveURL(/\/fr\/reset-password$/);
    await expect(blocked).toHaveURL(/\/fr\/forgot-password$/);
    const sent = await waitForSettledMails(account.email, RESET_SUBJECT, 1);

    // Le délai écoulé, la même demande passe (la troisième tentative de l'heure exige le défi : le faux widget le réussit seul).
    await blocked.waitForTimeout(PAUSE_MS);
    await blocked.getByRole('button', { name: 'Recevoir le code' }).click();
    await expect(blocked).toHaveURL(/\/fr\/reset-password$/);
    await waitForMails(account.email, RESET_SUBJECT, sent + 1);
  });

  test('défi après des demandes répétées : rien avant la troisième tentative, puis le script est chargé, le widget rendu avec la langue de la page, et la demande repart toute seule avec le jeton', async ({
    page,
  }) => {
    const account = await createAccount('reset-defi');
    const { requests } = await stubTurnstile(page, { mode: 'manual' });

    // Tentatives 1 et 2 : aucun défi, aucun appel à Cloudflare.
    await requestReset(page, account.email);
    let sent = await waitForSettledMails(account.email, RESET_SUBJECT, 1);
    await page.waitForTimeout(PAUSE_MS);
    await requestReset(page, account.email);
    sent = await waitForSettledMails(account.email, RESET_SUBJECT, sent + 1);
    expect(requests).toEqual([]);
    await page.waitForTimeout(PAUSE_MS);

    // Tentative 3 : le serveur exige le défi. Le script est chargé à cet instant seulement.
    await openForgotPassword(page);
    await page.locator('#forgot-email').fill(account.email);
    await page.getByRole('button', { name: 'Recevoir le code' }).click();
    await expect(
      page.getByText('Pour votre sécurité, confirmez que vous n’êtes pas un robot.'),
    ).toBeVisible();
    await expect(page.locator('[data-stub-widget]')).toHaveCount(1);
    expect(
      requests.some((url) =>
        url.startsWith('https://challenges.cloudflare.com/turnstile/v0/api.js'),
      ),
    ).toBe(true);
    expect(await turnstileRenders(page)).toEqual([
      { sitekey: '1x00000000000000000000AA', language: 'fr', size: 'flexible' },
    ]);
    // Le bouton reste inactif tant que le défi n'est pas réussi ; aucun code supplémentaire n'est parti.
    await expect(page.getByRole('button', { name: 'Recevoir le code' })).toBeDisabled();
    expect(await settledMailCount(account.email, RESET_SUBJECT)).toBe(sent);

    // Défi réussi : la demande est renvoyée toute seule, avec le jeton, et aboutit.
    await solveTurnstile(page);
    await expect(page).toHaveURL(/\/fr\/reset-password$/);
    await waitForMails(account.email, RESET_SUBJECT, sent + 1);
  });

  test('défi : un jeton refusé par le serveur (déjà utilisé) donne un message et un NOUVEAU défi, puis la demande aboutit avec un jeton valable', async ({
    page,
  }) => {
    const account = await createAccount('reset-defi-refuse');
    await stubTurnstile(page, { mode: 'manual' });
    await requestReset(page, account.email);
    let sent = await waitForSettledMails(account.email, RESET_SUBJECT, 1);
    await page.waitForTimeout(PAUSE_MS);
    await requestReset(page, account.email);
    sent = await waitForSettledMails(account.email, RESET_SUBJECT, sent + 1);
    await page.waitForTimeout(PAUSE_MS);

    await openForgotPassword(page);
    await page.locator('#forgot-email').fill(account.email);
    await page.getByRole('button', { name: 'Recevoir le code' }).click();
    await expect(page.locator('[data-stub-widget="1"]')).toHaveCount(1);

    // Premier défi : jeton « déjà utilisé » → refus, message, nouveau widget.
    await solveTurnstile(page, SPENT_TOKEN);
    await expect(page.getByText('La vérification a échoué. Réessayez.')).toBeVisible();
    await expect(page.locator('[data-stub-widget="2"]')).toHaveCount(1);
    expect(await settledMailCount(account.email, RESET_SUBJECT)).toBe(sent);
    await expect(page).toHaveURL(/\/fr\/forgot-password$/);

    // Second défi : jeton valable → la demande aboutit.
    await solveTurnstile(page);
    await expect(page).toHaveURL(/\/fr\/reset-password$/);
    await waitForMails(account.email, RESET_SUBJECT, sent + 1);
  });

  test('défi : si le script de Cloudflare ne se charge pas, un message l’indique, le bouton reste inactif, aucun code supplémentaire ne part', async ({
    page,
  }) => {
    const account = await createAccount('reset-defi-bloque');
    await requestReset(page, account.email);
    let sent = await waitForSettledMails(account.email, RESET_SUBJECT, 1);
    await page.waitForTimeout(PAUSE_MS);
    await requestReset(page, account.email);
    sent = await waitForSettledMails(account.email, RESET_SUBJECT, sent + 1);
    await page.waitForTimeout(PAUSE_MS);
    await stubTurnstile(page, { mode: 'block' });

    await openForgotPassword(page);
    await page.locator('#forgot-email').fill(account.email);
    await page.getByRole('button', { name: 'Recevoir le code' }).click();

    await expect(page.getByText(/La vérification n’a pas pu se charger/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Recevoir le code' })).toBeDisabled();
    await expect(page).toHaveURL(/\/fr\/forgot-password$/);
    expect(await settledMailCount(account.email, RESET_SUBJECT)).toBe(sent);
  });

  test('la sixième tentative de l’heure est bloquée (le défi est exigé à partir de la troisième), avec le temps d’attente', async ({
    page,
  }) => {
    const account = await createAccount('reset-six');
    await stubTurnstile(page);

    // Tentatives 1 et 2 : sans défi.
    let sent = 0;
    for (let i = 0; i < 2; i++) {
      await requestReset(page, account.email);
      sent = await waitForSettledMails(account.email, RESET_SUBJECT, sent + 1);
      await page.waitForTimeout(PAUSE_MS);
    }
    // Tentatives 3 et 4 : défi exigé puis réussi (le faux widget remet le jeton tout seul) : le code part.
    await openForgotPassword(page);
    await page.locator('#forgot-email').fill(account.email);
    await page.getByRole('button', { name: 'Recevoir le code' }).click();
    await expect(page).toHaveURL(/\/fr\/reset-password$/);
    sent = await waitForSettledMails(account.email, RESET_SUBJECT, sent + 1);
    await page.waitForTimeout(PAUSE_MS);
    // Tentatives 5 et 6 : défi exigé puis réussi, mais la sixième tentative de l'heure est refusée.
    await openForgotPassword(page);
    await page.locator('#forgot-email').fill(account.email);
    await page.getByRole('button', { name: 'Recevoir le code' }).click();

    await expect(page.getByText(/Trop de tentatives\. Réessayez dans \d+ min\./)).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/forgot-password$/);
    // Aucun code de plus n'est parti pour la sixième tentative.
    expect(await settledMailCount(account.email, RESET_SUBJECT)).toBe(sent);
  });
});

test.describe('réinitialisation du mot de passe', () => {
  test('cycle complet : code, nouveau mot de passe, session ouverte, ancien mot de passe refusé, nouveau accepté, autres sessions révoquées, notification et audit', async ({
    page,
    context,
    browser,
    clientIp,
  }) => {
    const account = await createAccount('reset-cycle');
    // Un autre appareil est déjà connecté avec l'ancien mot de passe.
    const other = await newSessionContext(browser, clientIp);
    const otherPage = await other.newPage();
    await logIn(otherPage, account);
    await expect(otherPage.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();

    await requestReset(page, account.email);
    const pendingCookie = await readPendingResetCookie(context);
    expect(pendingCookie).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
    const code = await waitForResetCode(account.email);
    await submitCode(page, code);
    await expect(
      page.getByText('Votre code est valable. Choisissez votre nouveau mot de passe.'),
    ).toBeVisible();
    // Un code valable n'ouvre AUCUNE session dans le navigateur : ni cookie de Supabase, ni suivi d'activité. Le proxy fermerait
    // sinon cette session au premier préchargement d'un lien de l'en-tête (page privée demandée), avant le choix du mot de passe.
    expect(await readActivity(context)).toBeNull();
    expect(await supabaseSessionCookies(context)).toHaveLength(0);
    await page.goto('/fr/dashboard');
    await expect(page).toHaveURL(/\/fr\/login/);
    await page.goto('/fr/reset-password');
    await expect(
      page.getByText('Votre code est valable. Choisissez votre nouveau mot de passe.'),
    ).toBeVisible();
    await submitNewPassword(page, NEW_PASSWORD);
    await expect(page.getByText('Mot de passe changé', { exact: true })).toBeVisible();

    // La session de CE navigateur est ouverte : « Ouvrir mon espace » mène au tableau de bord.
    await page.getByRole('button', { name: 'Ouvrir mon espace' }).click();
    await expectDashboardOpen(page, context);
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();
    expect(await readActivity(context)).toMatchObject({ userId: account.id });

    // Les AUTRES sessions sont révoquées : l'autre appareil est renvoyé à la connexion.
    await otherPage.goto('/fr/dashboard');
    await expect(otherPage).toHaveURL(/\/fr\/login/);
    await expect(otherPage.getByRole('heading', { name: /Bienvenue/ })).toHaveCount(0);
    await other.close();

    // E-mail de notification envoyé ; événements dans le journal d'audit.
    await waitForMails(account.email, NOTIFICATION_SUBJECT, 1);
    const audit = await admin
      .from('audit_logs')
      .select('action, outcome, actor_id, resource_id, ip_hash, before_state, after_state')
      .eq('resource_id', account.id)
      .eq('action', 'user.password_reset');
    expect(audit.error).toBeNull();
    expect(audit.data).toHaveLength(1);
    expect(audit.data?.[0]).toMatchObject({ outcome: 'success', resource_id: account.id });
    expect(JSON.stringify(audit.data)).not.toContain(account.email);
    expect(JSON.stringify(audit.data)).not.toContain(NEW_PASSWORD);

    // Déconnexion, puis : l'ancien mot de passe est refusé, le nouveau accepté.
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/fr\/login$/);
    await openLogin(page);
    await submitLoginAndWait(page, account.email, TEST_PASSWORD);
    await expect(page.getByText(INVALID_LOGIN)).toBeVisible();
    await page.locator('#login-password').fill('');
    await submitLogin(page, account.email, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/fr\/dashboard$/);

    // Le code est à USAGE UNIQUE : rejoué dans un autre navigateur (avec la même demande en cours), il est refusé.
    const replay = await newSessionContext(browser, clientIp);
    await replay.addCookies([pendingCookie!]);
    const replayPage = await replay.newPage();
    await replayPage.goto('/fr/reset-password');
    await submitCode(replayPage, code);
    await expect(
      replayPage.getByText(
        'Code incorrect ou déjà utilisé. Vérifiez-le ou demandez un nouveau code.',
      ),
    ).toBeVisible();
    await expect(replayPage.getByText('Votre code est valable.')).toHaveCount(0);
    await replay.close();
  });

  test('code expiré : message explicite, puis un nouveau code permet de terminer', async ({
    page,
    context,
  }) => {
    const account = await createAccount('reset-expire');
    await requestReset(page, account.email);
    const code = await waitForResetCode(account.email);
    // Le code a plus de dix minutes pour le service d'authentification (base) ET pour la demande (cookie signé).
    ageRecoveryCodeInDatabase(account.email);
    await setPendingResetCookie(context, account.email, Date.now() - 11 * 60_000);
    await page.reload();

    await submitCode(page, code);

    await expect(page.getByText('Ce code a expiré. Demandez un nouveau code.')).toBeVisible();
    await expect(page.getByText('Votre code est valable.')).toHaveCount(0);

    // Un nouveau code est demandé (pause : délai minimal) et la réinitialisation aboutit.
    await page.waitForTimeout(PAUSE_MS);
    await requestReset(page, account.email);
    const fresh = await waitForResetCode(account.email, [code]);
    await submitCode(page, fresh);
    await submitNewPassword(page, NEW_PASSWORD);
    await expect(page.getByText('Mot de passe changé', { exact: true })).toBeVisible();
  });

  test('code incorrect : message, puis cinq essais au plus par adresse : le sixième est refusé même avec le bon code', async ({
    page,
  }) => {
    const account = await createAccount('reset-essais');
    await requestReset(page, account.email);
    const code = await waitForResetCode(account.email);

    for (let i = 0; i < 5; i++) {
      await submitCode(page, '000000');
      await expect(
        page.getByText('Code incorrect ou déjà utilisé. Vérifiez-le ou demandez un nouveau code.'),
      ).toBeVisible();
    }
    await submitCode(page, code);

    await expect(page.getByText(/Trop d’essais\. Réessayez dans \d+ min\./)).toBeVisible();
    await expect(page.getByText('Votre code est valable.')).toHaveCount(0);
  });

  test('sans demande en cours, la page propose de demander un code et n’ouvre aucun formulaire ; un cookie falsifié n’y change rien', async ({
    page,
    context,
  }) => {
    await page.goto('/fr/reset-password');
    await expect(page.getByText('Demande introuvable')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Demander un code' })).toHaveAttribute(
      'href',
      '/fr/forgot-password',
    );
    await expect(page.getByLabel('Code reçu par e-mail')).toHaveCount(0);

    await context.addCookies([
      { name: 'nearesto_pending_reset', value: 'abc.def', domain: 'localhost', path: '/' },
      { name: 'nearesto_reset_verified', value: 'abc.def', domain: 'localhost', path: '/' },
    ]);
    await page.reload();
    await expect(page.getByText('Demande introuvable')).toBeVisible();
    await expect(page.locator('#reset-password')).toHaveCount(0);
  });

  test('un utilisateur déjà connecté ne peut pas changer son mot de passe par cette page sans code', async ({
    page,
  }) => {
    const account = await createAccount('reset-connecte');
    await logIn(page, account);

    await page.goto('/fr/reset-password');

    await expect(page.getByText('Demande introuvable')).toBeVisible();
    await expect(page.locator('#reset-password')).toHaveCount(0);
  });

  test('mot de passe refusé : règle non respectée, confirmation différente, puis identique à l’ancien ; le code reste valable jusqu’à la réussite', async ({
    page,
  }) => {
    const account = await createAccount('reset-regles');
    await requestReset(page, account.email);
    await submitCode(page, await waitForResetCode(account.email));
    await expect(page.locator('#reset-password')).toBeVisible();

    // Règle non respectée et confirmation différente : refusés par le navigateur, sans envoi.
    await page.locator('#reset-password').fill('abcdefghij');
    await page.locator('#reset-confirm-password').fill('autre');
    await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
    await expect(page.getByText('Ajoutez au moins un chiffre.')).toBeVisible();
    await expect(page.getByText('Les deux mots de passe sont différents.')).toBeVisible();

    // Identique à l'ancien : refusé par le serveur (le service le dit), le code reste valable.
    await submitNewPassword(page, TEST_PASSWORD);
    await expect(page.getByText('Choisissez un mot de passe différent de l’ancien.')).toBeVisible();
    await submitNewPassword(page, NEW_PASSWORD);
    await expect(page.getByText('Mot de passe changé', { exact: true })).toBeVisible();
  });

  test('un compte dont l’adresse n’était pas vérifiée peut réinitialiser son mot de passe : l’adresse est alors confirmée', async ({
    page,
  }) => {
    const account = await createAccount('reset-non-verifie', { confirmed: false });
    await requestReset(page, account.email);
    await submitCode(page, await waitForResetCode(account.email));
    await submitNewPassword(page, NEW_PASSWORD);
    await expect(page.getByText('Mot de passe changé', { exact: true })).toBeVisible();

    const user = await admin.auth.admin.getUserById(account.id);
    expect(user.data.user?.email_confirmed_at).toBeTruthy();
  });

  test('la page est servie sans mise en cache, et ses cookies sont réservés au serveur', async ({
    page,
    context,
  }) => {
    const account = await createAccount('reset-cookies');
    await requestReset(page, account.email);

    const response = await page.request.get('/fr/reset-password');
    expect(response.headers()['cache-control']).toMatch(/no-store|no-cache|private/);
    expect(await page.evaluate(() => document.cookie)).not.toMatch(/nearesto_pending_reset|sb-/);
    expect(
      (await context.cookies()).find((cookie) => cookie.name === 'nearesto_pending_reset'),
    ).toMatchObject({
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
    });
    await waitForResetCode(account.email);
  });
});

test.describe('en-têtes de sécurité des pages de récupération', () => {
  test('seule la page « mot de passe oublié » autorise Cloudflare (script et cadre), avec une seule CSP, dans chaque langue', async ({
    page,
  }) => {
    for (const locale of ['fr', 'en', 'es', 'pt', 'ar']) {
      const response = await page.request.get(`/${locale}/forgot-password`);
      const policies = response
        .headersArray()
        .filter((header) => header.name.toLowerCase() === 'content-security-policy');

      expect(policies, `${locale} : une seule CSP`).toHaveLength(1);
      const policy = policies[0]!.value;
      expect(policy).toMatch(/script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
      expect(policy).toContain('frame-src https://challenges.cloudflare.com');
      expect(policy).toContain("default-src 'self'");
      expect(policy).not.toContain('unsafe-eval');
    }
    for (const path of ['/fr/login', '/fr/signup', '/fr/reset-password', '/fr', '/fr/dashboard']) {
      const response = await page.request.get(path, { maxRedirects: 0 });
      const policies = response
        .headersArray()
        .filter((header) => header.name.toLowerCase() === 'content-security-policy');

      expect(policies, `${path} : une seule CSP`).toHaveLength(1);
      expect(policies[0]!.value, path).not.toContain('cloudflare');
      expect(policies[0]!.value, path).toContain("frame-src 'none'");
    }
  });

  test('aucune erreur de console ni violation de la CSP sur la page « mot de passe oublié », avec le défi affiché', async ({
    page,
  }) => {
    const account = await createAccount('reset-csp');
    const problems: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console : ${message.text()}`);
    });
    page.on('pageerror', (error) => problems.push(`exception : ${error.message}`));
    await page.addInitScript(() => {
      (window as unknown as { __violations: string[] }).__violations = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        (window as unknown as { __violations: string[] }).__violations.push(
          `${event.violatedDirective} ← ${event.blockedURI}`,
        );
      });
    });
    await stubTurnstile(page, { mode: 'manual' });
    await requestReset(page, account.email);
    await page.waitForTimeout(PAUSE_MS);
    await requestReset(page, account.email);
    await page.waitForTimeout(PAUSE_MS);

    await openForgotPassword(page);
    await page.locator('#forgot-email').fill(account.email);
    await page.getByRole('button', { name: 'Recevoir le code' }).click();
    await expect(page.locator('[data-stub-widget]')).toHaveCount(1);

    expect(
      await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations),
    ).toEqual([]);
    expect(problems).toEqual([]);
  });
});

test.describe('journaux du serveur et audit sans donnée personnelle', () => {
  test('après demandes (compte existant, inconnu, champ piège), codes faux, réinitialisation et changement : ni adresse, ni mot de passe, ni code, ni jeton dans les journaux ni dans l’audit', async ({
    page,
    context,
  }) => {
    test.skip(
      !existsSync(SERVER_LOG),
      'Journal du serveur de test absent : serveur déjà lancé sans scripts/e2e-server.mjs.',
    );
    const account = await createAccount('reset-journaux');
    const unknown = uniqueEmail('reset-journaux-inconnu');
    const trapped = uniqueEmail('reset-journaux-piege');
    await stubTurnstile(page);

    await requestReset(page, unknown);
    await page.waitForTimeout(PAUSE_MS);
    await openForgotPassword(page);
    await page.locator('#forgot-email').fill(trapped);
    await page.locator('input[name="website"]').fill('http://spam.example', { force: true });
    await page.getByRole('button', { name: 'Recevoir le code' }).click();
    await expect(page).toHaveURL(/\/fr\/reset-password$/);
    await page.waitForTimeout(PAUSE_MS);

    await requestReset(page, account.email);
    const code = await waitForResetCode(account.email);
    await submitCode(page, '000000');
    await expect(page.getByText(/Code incorrect ou déjà utilisé/)).toBeVisible();
    await submitCode(page, code);
    await submitNewPassword(page, NEW_PASSWORD);
    await expect(page.getByText('Mot de passe changé', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Ouvrir mon espace' }).click();
    await expectDashboardOpen(page, context);
    await page.goto('/fr/dashboard/profile');
    await page.locator('#change-current-password').fill('Mauvais-2026-mdp');
    await page.locator('#change-password').fill('Encore-Un-2026-mdp');
    await page.locator('#change-confirm-password').fill('Encore-Un-2026-mdp');
    await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
    await expect(page.getByText('Mot de passe actuel incorrect.')).toBeVisible();
    expect(await readActivity(context)).toMatchObject({ userId: account.id });

    const log = readFileSync(SERVER_LOG, 'utf8');
    for (const secret of [
      account.email,
      unknown,
      trapped,
      NEW_PASSWORD,
      TEST_PASSWORD,
      'Mauvais-2026-mdp',
      'Encore-Un-2026-mdp',
      code,
      'XXXX.DUMMY',
      'spam.example',
    ]) {
      expect(log, `le journal du serveur contient « ${secret} »`).not.toContain(secret);
    }
    // Les événements attendus sont bien journalisés (sans donnée personnelle).
    expect(log).toContain('password_reset_honeypot');

    const audit = await admin
      .from('audit_logs')
      .select('action, outcome, actor_id, resource_id, ip_hash, before_state, after_state')
      .in('action', [
        'user.password_reset_requested',
        'user.password_reset',
        'user.password_change_failed',
      ])
      .order('occurred_at', { ascending: false })
      .limit(100);
    expect(audit.error).toBeNull();
    const text = JSON.stringify(audit.data);
    for (const secret of [
      account.email,
      unknown,
      trapped,
      NEW_PASSWORD,
      'Mauvais-2026-mdp',
      code,
    ]) {
      expect(text, `l’audit contient « ${secret} »`).not.toContain(secret);
    }
    const mine = (audit.data ?? []).filter((row) => row.resource_id === account.id);
    expect(mine.map((row) => `${row.action}:${row.outcome}`).sort()).toEqual([
      'user.password_change_failed:denied',
      'user.password_reset:success',
    ]);
    for (const row of audit.data ?? []) expect(row.ip_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
