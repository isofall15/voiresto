import type { Page } from '@playwright/test';
import {
  encodePending,
  PENDING_COOKIE_NAME,
} from '../../src/features/auth/services/pending-verification';
import { expect, test, TEST_PASSWORD, uniqueEmail } from './helpers/fixtures';
import { resendCode, submitSignUp } from './helpers/signup-flow';
import {
  adminClient,
  ageCodeInDatabase,
  hmacKey,
  mailCount,
  waitForCode,
} from './helpers/local-stack';

// Parcours d'inscription et de vérification de l'adresse e-mail (prompt 10), de bout en bout sur la pile Supabase locale :
// vrai navigateur, vrai serveur de production, vrai service d'authentification, vrai code lu dans Mailpit, contenu réel
// de la base. Chaque test a sa propre adresse e-mail et sa propre adresse IP (voir helpers/fixtures.ts).

const admin = adminClient();
const createdEmails: string[] = [];

test.afterEach(async () => {
  // Aucun compte d'essai n'est conservé (le profil et les rôles partent avec le compte).
  for (const email of createdEmails.splice(0)) {
    const profile = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (profile.data?.id) await admin.auth.admin.deleteUser(profile.data.id as string);
  }
});

function newEmail(label: string): string {
  const email = uniqueEmail(label);
  createdEmails.push(email);
  return email;
}

type SignUpFields = {
  email: string;
  fullName?: string;
  phone?: string;
  password?: string;
  confirmation?: string;
};

async function openSignUp(page: Page): Promise<void> {
  await page.goto('/fr/signup');
  // Le bouton n'est actif qu'une fois la page prête (hydratée) : on ne saisit rien avant.
  await expect(page.getByRole('button', { name: 'Créer mon compte' })).toBeEnabled();
}

async function fillSignUp(page: Page, fields: SignUpFields): Promise<void> {
  const password = fields.password ?? TEST_PASSWORD;
  await page.locator('#signup-full-name').fill(fields.fullName ?? 'Awa Diop');
  await page.locator('#signup-email').fill(fields.email);
  if (fields.phone !== undefined) await page.locator('#signup-phone').fill(fields.phone);
  await page.locator('#signup-password').fill(password);
  await page.locator('#signup-confirm-password').fill(fields.confirmation ?? password);
}

/** Inscription jusqu'à la page de vérification. Renvoie le nombre d'envois du formulaire (1 = aucun nouvel essai). */
async function signUp(page: Page, fields: SignUpFields): Promise<number> {
  await openSignUp(page);
  await fillSignUp(page, fields);
  const attempts = await submitSignUp(page);
  await expect(page).toHaveURL(/\/fr\/verify-email$/);
  await expect(page.getByRole('button', { name: 'Valider' })).toBeEnabled();
  return attempts;
}

/**
 * E-mails reçus depuis `before` après un envoi qui a demandé `attempts` essais : EXACTEMENT un quand l'envoi a réussi du
 * premier coup (le cas ordinaire) ; sinon au moins un, et au plus un par essai (un essai refusé par un délai passager du
 * service d'authentification a pu envoyer son e-mail avant d'échouer, voir helpers/signup-flow.ts).
 */
async function expectNewMails(email: string, before: number, attempts: number): Promise<void> {
  const added = (await mailCount(email)) - before;
  expect(added).toBeGreaterThanOrEqual(1);
  expect(added).toBeLessThanOrEqual(attempts);
}

async function enterCode(page: Page, code: string): Promise<void> {
  await page.getByLabel('Code de vérification').fill(code);
  await page.getByRole('button', { name: 'Valider' }).click();
}

/** Remplace le cookie de vérification en cours par un cookie signé, daté de `ageSeconds` secondes. */
async function ageVerificationCookie(page: Page, email: string, ageSeconds: number): Promise<void> {
  await page.context().addCookies([
    {
      name: PENDING_COOKIE_NAME,
      value: encodePending({ email, sentAt: Date.now() - ageSeconds * 1000 }, hmacKey()),
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

/** Un code à six chiffres qui n'est certainement pas `real` (le vrai code est lu dans Mailpit). */
function wrongCode(real: string, index = 0): string {
  const candidate = String(100001 + index * 111);
  return candidate === real ? String(200002 + index) : candidate;
}

test.describe('inscription', () => {
  test('inscription complète : compte, profil et rôle créés, puis le tableau de bord s’ouvre', async ({
    page,
  }) => {
    const email = newEmail('succes');
    await openSignUp(page);
    await fillSignUp(page, { email, fullName: 'Awa Diop', phone: '+221 77 123 45 67' });
    await submitSignUp(page);

    await expect(page).toHaveURL(/\/fr\/verify-email$/);
    await expect(
      page.getByText(/Nous avons envoyé un code à six chiffres à e\*\*\*@exemple\.test/),
    ).toBeVisible();
    // L'adresse complète n'est jamais affichée : seulement sa version masquée.
    await expect(page.getByText(email)).toHaveCount(0);
    await expect(page.getByLabel('Code de vérification')).toBeFocused();

    await enterCode(page, await waitForCode(email));
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Bienvenue, Awa Diop !' })).toBeVisible();

    // La base contient exactement ce que l'utilisateur a saisi, et un seul rôle : « restaurateur ».
    const profile = await admin
      .from('profiles')
      .select('id, full_name, email, phone')
      .eq('email', email)
      .single();
    expect(profile.error).toBeNull();
    expect(profile.data).toMatchObject({ full_name: 'Awa Diop', email, phone: '+221771234567' });
    const roles = await admin.from('user_roles').select('role').eq('user_id', profile.data?.id);
    expect(roles.data).toEqual([{ role: 'restaurateur' }]);
  });

  test('téléphone facultatif : l’inscription réussit sans téléphone, le profil n’en a pas', async ({
    page,
  }) => {
    const email = newEmail('sans-tel');
    await signUp(page, { email, fullName: 'Moussa Ndiaye' });

    await enterCode(page, await waitForCode(email));
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
    const profile = await admin.from('profiles').select('phone').eq('email', email).single();
    expect(profile.data).toEqual({ phone: null });
  });

  test('téléphone : le pays se choisit dans la liste lue dans la base, le profil reçoit le numéro complet', async ({
    page,
  }) => {
    const email = newEmail('indicatif');
    const countries = await admin.from('countries').select('iso2', { count: 'exact', head: true });
    expect(countries.count).toBeGreaterThan(0);

    await openSignUp(page);
    const list = page.getByLabel('Indicatif du pays');
    // Une option par pays de la table, plus l'option vide.
    await expect(list.locator('option')).toHaveCount((countries.count ?? 0) + 1);

    await list.selectOption({ label: 'Sénégal (+221)' });
    await fillSignUp(page, { email, fullName: 'Awa Diop', phone: '77 123 45 67' });
    await submitSignUp(page);
    await enterCode(page, await waitForCode(email));
    await expect(page).toHaveURL(/\/fr\/dashboard$/);

    const profile = await admin.from('profiles').select('phone').eq('email', email).single();
    expect(profile.data).toEqual({ phone: '+221771234567' });
  });

  test('téléphone : un numéro sans pays choisi est refusé à l’écran, avant tout envoi', async ({
    page,
  }) => {
    const email = newEmail('sans-pays');
    await openSignUp(page);
    await fillSignUp(page, { email, phone: '771234567' });
    await page.getByRole('button', { name: 'Créer mon compte' }).click();

    await expect(page.getByText('Choisissez le pays du numéro.')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/signup$/);
    expect(await mailCount(email)).toBe(0);
  });

  test('téléphone : la liste des pays est dans la langue de la page', async ({ page }) => {
    await page.goto('/en/signup');
    await expect(
      page.getByLabel('Country code').locator('option', { hasText: 'Senegal (+221)' }),
    ).toHaveCount(1);

    await page.goto('/fr/signup');
    await expect(
      page.getByLabel('Indicatif du pays').locator('option', { hasText: 'Sénégal (+221)' }),
    ).toHaveCount(1);
  });

  test('mots de passe différents : l’erreur s’affiche à l’écran et rien n’est envoyé', async ({
    page,
  }) => {
    const email = newEmail('mismatch');
    const actionRequests: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST') actionRequests.push(request.url());
    });

    await openSignUp(page);
    await fillSignUp(page, { email, confirmation: 'Autre-2026-mdp' });
    await page.getByRole('button', { name: 'Créer mon compte' }).click();

    await expect(page.getByText('Les deux mots de passe sont différents.')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/signup$/);
    expect(actionRequests).toHaveLength(0);
    // La saisie est conservée.
    await expect(page.locator('#signup-email')).toHaveValue(email);
    expect(await mailCount(email)).toBe(0);
  });

  test('mot de passe trop faible : message précis et indicateur de solidité', async ({ page }) => {
    await openSignUp(page);
    await page.locator('#signup-password').fill('abcdefg');
    await expect(page.locator('[data-strength="weak"]')).toBeVisible();
    await page.locator('#signup-password').fill('abcdefgh1');
    await expect(page.locator('[data-strength="medium"]')).toBeVisible();
    await page.locator('#signup-password').fill('Abcdefgh1-Tres-Long!');
    await expect(page.locator('[data-strength="strong"]')).toBeVisible();

    await page.locator('#signup-password').fill('abcdefghij');
    await page.locator('#signup-password').blur();
    await expect(page.getByText('Ajoutez au moins un chiffre.')).toBeVisible();
  });

  test('adresse déjà inscrite : même parcours, aucune révélation, voie de récupération proposée', async ({
    page,
  }) => {
    const email = newEmail('existant');
    const created = await admin.auth.admin.createUser({
      email,
      password: TEST_PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: 'Titulaire Initial' },
    });
    expect(created.error).toBeNull();

    await signUp(page, { email, fullName: 'Usurpateur', password: 'Autre-2026-mdp' });

    // Même page, même texte qu'une nouvelle inscription : rien ne dit qu'un compte existe déjà.
    await expect(page.getByText(/Nous avons envoyé un code à six chiffres/)).toBeVisible();
    await expect(page.getByText(/existe déjà|déjà inscrit|déjà utilisé/i)).toHaveCount(0);
    // La voie de récupération est proposée à tout le monde.
    await expect(page.getByRole('link', { name: 'Se connecter' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mot de passe oublié' })).toBeVisible();
    // Aucun e-mail n'a été envoyé, et le compte existant est intact.
    await page.waitForTimeout(1500);
    expect(await mailCount(email)).toBe(0);
    const profile = await admin.from('profiles').select('full_name').eq('email', email).single();
    expect(profile.data).toEqual({ full_name: 'Titulaire Initial' });

    // Aucun code ne peut ouvrir ce compte à travers l'inscription.
    await enterCode(page, '123456');
    await expect(page.getByText(/Code incorrect/)).toBeVisible();
  });

  test('compte non vérifié qui recommence : un nouveau code est envoyé et fonctionne', async ({
    page,
  }) => {
    const email = newEmail('reprise');
    await signUp(page, { email });
    const first = await waitForCode(email);
    // Le décompte part de ce qui est déjà reçu : une inscription rejouée a pu envoyer plus d'un e-mail.
    const received = await mailCount(email);

    // Le service d'authentification refuse un second e-mail demandé moins d'une seconde après le premier
    // (supabase/config.toml, max_frequency) : on recule l'envoi dans la base, comme si la première tentative était ancienne.
    ageCodeInDatabase(email);
    const attempts = await signUp(page, { email });
    const second = await waitForCode(email, [first]);
    expect(second).not.toBe(first);
    await expectNewMails(email, received, attempts);

    await enterCode(page, second);
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
  });

  test('double clic : une seule inscription, un seul e-mail', async ({ page }) => {
    const email = newEmail('double-clic');
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.headers()['next-action'])
        posts.push(request.url());
    });

    await openSignUp(page);
    await fillSignUp(page, { email });
    await page.getByRole('button', { name: 'Créer mon compte' }).dblclick();

    // Issue du premier envoi : la page de vérification, ou (poste très chargé, service d'authentification local trop lent)
    // le message générique d'erreur. Dans les deux cas, la propriété éprouvée ici est la même : UN SEUL envoi pour un
    // double clic.
    const outcome = await expect
      .poll(
        async () => {
          if (/\/fr\/verify-email$/.test(page.url())) return 'ouverte';
          const alert = page.getByRole('alert').filter({ hasText: /Une erreur est survenue/ });
          return (await alert.isVisible()) ? 'erreur' : 'attente';
        },
        { timeout: 60_000 },
      )
      .not.toBe('attente')
      .then(() => (/\/fr\/verify-email$/.test(page.url()) ? 'ouverte' : 'erreur'));
    await page.waitForTimeout(1000);
    expect(posts).toHaveLength(1);

    if (outcome === 'ouverte') {
      await waitForCode(email);
      await page.waitForTimeout(1500);
      expect(posts).toHaveLength(1);
      expect(await mailCount(email)).toBe(1);
    } else {
      // Erreur passagère : un nouvel essai (annoté dans le rapport) doit aboutir ; le double clic, lui, n'a rien envoyé de plus.
      await submitSignUp(page);
      await waitForCode(email);
    }
  });

  test('perte de connexion pendant l’envoi : message clair, saisie conservée, nouvel essai possible', async ({
    page,
  }) => {
    const email = newEmail('hors-ligne');
    await openSignUp(page);
    await fillSignUp(page, { email, phone: '+221771234567' });

    // La connexion tombe PENDANT l'envoi : coupée au moment où la demande part (depuis le prompt 25, un bouton est désactivé
    // quand la connexion manque déjà avant l'envoi).
    await page.route('**/fr/signup', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      await page.context().setOffline(true);
      return route.abort('internetdisconnected');
    });
    await page.getByRole('button', { name: 'Créer mon compte' }).click();
    await expect(page.getByText(/Connexion perdue/)).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/signup$/);
    await expect(page.locator('#signup-email')).toHaveValue(email);
    await expect(page.locator('#signup-phone')).toHaveValue('+221771234567');
    await expect(page.locator('#signup-password')).toHaveValue(TEST_PASSWORD);
    // Tant que la connexion manque : aucun nouvel envoi possible, avec le message qui l'explique.
    await expect(page.getByRole('button', { name: 'Créer mon compte' })).toBeDisabled();
    await expect(page.getByText(/le paiement et les modifications sont indisponibles/)).toBeVisible();

    // Nouvel essai une fois la connexion revenue (rejoué, comme un utilisateur, si le service répond « Une erreur est
    // survenue » : voir helpers/signup-flow.ts).
    await page.unroute('**/fr/signup');
    await page.context().setOffline(false);
    await submitSignUp(page);
    await expect(page).toHaveURL(/\/fr\/verify-email$/);
    expect(await waitForCode(email)).toMatch(/^\d{6}$/);
  });
});

test.describe('vérification de l’adresse e-mail', () => {
  test('code incorrect : message explicite, la page reste ouverte', async ({ page }) => {
    const email = newEmail('code-faux');
    await signUp(page, { email });
    const real = await waitForCode(email);

    await enterCode(page, wrongCode(real));
    await expect(page.getByText('Code incorrect. Vérifiez le code et réessayez.')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/verify-email$/);

    // Le bon code fonctionne encore après une erreur.
    await enterCode(page, real);
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
  });

  test('code incomplet : refusé avant l’envoi', async ({ page }) => {
    const email = newEmail('code-court');
    await signUp(page, { email });

    await enterCode(page, '123');
    await expect(page.getByText('Le code contient six chiffres.')).toBeVisible();
  });

  test('collage : « 123 456 » donne six chiffres, les lettres sont retirées', async ({ page }) => {
    const email = newEmail('collage');
    await signUp(page, { email });
    const code = await waitForCode(email);
    const field = page.getByLabel('Code de vérification');

    await field.focus();
    await page.evaluate(
      async (value) => {
        const input = document.activeElement as HTMLInputElement;
        const data = new DataTransfer();
        data.setData('text/plain', value);
        input.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        );
      },
      `Code : ${code.slice(0, 3)} ${code.slice(3)}`,
    );

    await expect(field).toHaveValue(code);
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
  });

  test('code expiré : message explicite, puis un nouveau code fonctionne', async ({ page }) => {
    const email = newEmail('expire');
    await signUp(page, { email });
    const first = await waitForCode(email);

    // Dix minutes écoulées : le service d'authentification refuse l'ancien code, et le cookie de vérification en cours
    // date de plus de dix minutes (c'est lui qui permet de dire « expiré » plutôt que « incorrect »).
    ageCodeInDatabase(email);
    await ageVerificationCookie(page, email, 11 * 60);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Valider' })).toBeEnabled();

    await enterCode(page, first);
    await expect(page.getByText('Ce code a expiré. Demandez un nouveau code.')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/verify-email$/);

    // Le renvoi est possible (plus de 60 secondes se sont écoulées) : la confirmation « Un nouveau code a été envoyé. » s'affiche
    // (rejoué comme un utilisateur si le service répond « Une erreur est survenue » : helpers/signup-flow.ts), puis le nouveau
    // code ouvre le compte.
    await resendCode(page);
    const second = await waitForCode(email, [first]);
    await enterCode(page, second);
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
  });

  test('renvoi du code : délai de 60 secondes à l’écran ET imposé par le serveur', async ({
    page,
    clientIp,
  }) => {
    const email = newEmail('renvoi');
    await signUp(page, { email });
    const first = await waitForCode(email);
    // Le décompte part de ce qui est déjà reçu : une inscription rejouée a pu envoyer plus d'un e-mail.
    const afterSignUp = await mailCount(email);

    // Juste après l'envoi : le bouton est inactif et indique le délai.
    const resend = page.getByRole('button', { name: /Renvoyer le code/ });
    await expect(resend).toBeDisabled();
    await expect(resend).toHaveText(/Renvoyer le code dans \d+ s/);

    // 61 secondes plus tard (cookie vieilli, et envoi reculé dans la base : le service d'authentification refuserait un second
    // e-mail demandé moins d'une seconde après le premier) : le bouton est actif, le renvoi envoie un nouveau code.
    ageCodeInDatabase(email);
    await ageVerificationCookie(page, email, 61);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Renvoyer le code' })).toBeEnabled();
    const actionRequest = page.waitForRequest(
      (request) => request.method() === 'POST' && request.headers()['next-action'] !== undefined,
    );
    // La confirmation « Un nouveau code a été envoyé. » s'affiche (renvoi rejoué comme un utilisateur si le service répond « Une
    // erreur est survenue » : helpers/signup-flow.ts).
    const clicks = await resendCode(page);
    const captured = await actionRequest;
    await expect(page.getByRole('button', { name: /Renvoyer le code dans \d+ s/ })).toBeDisabled();
    const second = await waitForCode(email, [first]);
    expect(second).not.toBe(first);
    // Le renvoi envoie exactement UN e-mail de plus (au plus un par clic si le renvoi a été rejoué).
    await expectNewMails(email, afterSignUp, clicks);
    const afterResend = await mailCount(email);

    // Contourner la page ne contourne rien : la même requête, rejouée tout de suite, est refusée par le serveur.
    const replay = await page.request.post(captured.url(), {
      headers: {
        'next-action': captured.headers()['next-action'] ?? '',
        'content-type': captured.headers()['content-type'] ?? 'text/plain;charset=UTF-8',
        'x-vercel-forwarded-for': clientIp,
      },
      data: captured.postData() ?? '[{}]',
    });
    expect(await replay.text()).toContain('RATE_LIMITED');
    // Aucun e-mail de plus : le renvoi rejoué a été refusé avant tout envoi.
    expect(await mailCount(email)).toBe(afterResend);
  });

  test('cinq codes erronés : blocage temporaire, même avec le bon code', async ({ page }) => {
    const email = newEmail('blocage');
    await signUp(page, { email });
    const real = await waitForCode(email);

    for (let attempt = 0; attempt < 5; attempt++) {
      await enterCode(page, wrongCode(real, attempt));
      await expect(page.getByText('Code incorrect. Vérifiez le code et réessayez.')).toBeVisible();
    }

    await enterCode(page, real);
    await expect(page.getByText(/Trop d’essais\. Réessayez dans \d+ min\./)).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/verify-email$/);
    // Le compte n'a pas été ouvert : le profil n'est pas vérifié (aucune session).
    await expect(page.getByRole('heading', { name: /Bienvenue/ })).toHaveCount(0);
  });

  test('fermer la page puis y revenir : la vérification reprend là où elle s’était arrêtée', async ({
    page,
  }) => {
    const email = newEmail('retour');
    await signUp(page, { email });
    const code = await waitForCode(email);

    await page.goto('/fr');
    await page.goto('/fr/verify-email');
    await expect(
      page.getByText(/Nous avons envoyé un code à six chiffres à e\*\*\*@exemple\.test/),
    ).toBeVisible();

    await enterCode(page, code);
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
  });

  test('sans inscription en cours : la page propose de recommencer', async ({ page }) => {
    await page.goto('/fr/verify-email');

    await expect(page.getByText('Inscription introuvable')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Créer mon compte' })).toBeVisible();
    await expect(page.getByLabel('Code de vérification')).toHaveCount(0);
  });

  test('un cookie de vérification falsifié est refusé', async ({ page }) => {
    await page.context().addCookies([
      {
        name: PENDING_COOKIE_NAME,
        value: encodePending(
          { email: 'victime@exemple.test', sentAt: Date.now() },
          'une-autre-cle-de-signature',
        ),
        domain: 'localhost',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto('/fr/verify-email');

    await expect(page.getByText('Inscription introuvable')).toBeVisible();
  });
});
