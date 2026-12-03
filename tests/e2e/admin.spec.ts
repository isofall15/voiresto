import AxeBuilder from '@axe-core/playwright';
import type { Page, Request } from '@playwright/test';
import {
  ageSession,
  createAccount,
  deleteCreatedAccounts,
  logIn,
  readProfile,
  type TestAccount,
} from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import { totpCode } from './helpers/totp';

// Espace d'administration (prompt 20), sur le serveur de production et la vraie pile locale : qui ouvre chaque page et chaque
// action, la double authentification (le serveur de test ne la désactive pas), l'inactivité de 30 minutes, l'élévation de
// privilèges et le journal. Les politiques de la base sont éprouvées à part (supabase/tests/database/34-admin-space.test.sql).
const db = adminClient();

test.afterAll(deleteCreatedAccounts);

const NOT_FOUND = 'Page introuvable';
const PERMISSION_PAGES = ['/fr/admin/users', '/fr/admin/audit'];

async function grant(userId: string, permissions: string[]): Promise<void> {
  const { error } = await db
    .from('user_permissions')
    .insert(permissions.map((permission_code) => ({ user_id: userId, permission_code })));
  expect(error).toBeNull();
}

async function createAdmin(label: string, permissions: string[] = []): Promise<TestAccount> {
  const account = await createAccount(label, { role: 'admin', fullName: 'Fatou Ndiaye' });
  if (permissions.length > 0) await grant(account.id, permissions);
  return account;
}

async function createSuperadmin(label: string): Promise<TestAccount> {
  const account = await createAccount(label, { fullName: 'Mariama Ba' });
  expect((await db.from('user_roles').delete().eq('user_id', account.id)).error).toBeNull();
  expect(
    (await db.from('user_roles').insert({ user_id: account.id, role: 'superadmin' })).error,
  ).toBeNull();
  return account;
}

async function rolesOf(userId: string): Promise<string[]> {
  const { data, error } = await db.from('user_roles').select('role').eq('user_id', userId);
  expect(error).toBeNull();
  return (data ?? []).map((row) => row.role as string).sort();
}

/** Saisit le code de l'application d'authentification, puis attend l'espace d'administration. */
async function submitCode(page: Page, code: string): Promise<void> {
  await page.getByLabel('Code à six chiffres').fill(code);
  await page.getByRole('button', { name: 'Vérifier' }).click();
}

/** Première configuration de la double authentification : renvoie la clé affichée (le « téléphone » de l'essai). */
async function enrol(page: Page): Promise<string> {
  await expect(page).toHaveURL(/\/fr\/admin\/mfa$/);
  await page.getByRole('button', { name: 'Configurer l’application' }).click();
  await expect(page.getByRole('img', { name: /Code QR/ })).toBeVisible();
  const secret = (await page.locator('main code').innerText()).trim();
  await submitCode(page, totpCode(secret));
  await expect(page).toHaveURL(/\/fr\/admin$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Espace administrateur' })).toBeVisible();
  return secret;
}

/** Connexion d'un compte d'administration jusqu'à l'espace d'administration (deux facteurs). */
async function openAdmin(page: Page, account: TestAccount): Promise<string> {
  await logIn(page, account);
  await page.goto('/fr/admin');
  return enrol(page);
}

async function expectNotFound(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: NOT_FOUND }), path).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navigation d’administration' })).toHaveCount(0);
}

/** Violations de la CSP des pages privées (à nonce) et erreurs de script. */
async function watchProblems(page: Page): Promise<() => Promise<string[]>> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`exception : ${error.message}`));
  await page.addInitScript(() => {
    const store = window as unknown as { __violations: string[] };
    store.__violations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      store.__violations.push(`${event.violatedDirective} ← ${event.blockedURI || 'inline'}`);
    });
  });
  return async () => [
    ...errors,
    ...(await page.evaluate(() => (window as unknown as { __violations?: string[] }).__violations ?? [])),
  ];
}

async function expectAccessible(page: Page): Promise<void> {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

/** Requête d'action serveur envoyée par le navigateur pendant `trigger`. */
async function captureAction(page: Page, trigger: () => Promise<void>): Promise<Request> {
  const sent = page.waitForRequest(
    (request) => request.method() === 'POST' && request.headers()['next-action'] !== undefined,
  );
  await trigger();
  return sent;
}

/** Rejoue une action capturée avec la session d'une AUTRE page et une autre saisie. */
async function replay(
  page: Page,
  captured: Request,
  clientIp: string,
  input: Record<string, unknown>,
): Promise<string> {
  const response = await page.request.post(captured.url(), {
    headers: {
      'next-action': captured.headers()['next-action'] ?? '',
      'content-type': captured.headers()['content-type'] ?? 'text/plain;charset=UTF-8',
      'x-vercel-forwarded-for': clientIp,
    },
    data: JSON.stringify([input]),
  });
  return response.text();
}

async function confirmIn(page: Page): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmer' }).click();
}

test.describe('administration : accès aux pages', () => {
  test('un visiteur est renvoyé à la connexion depuis chaque page', async ({ page }) => {
    for (const path of ['/fr/admin', '/fr/admin/mfa', ...PERMISSION_PAGES]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/fr\/login(\?|$)/);
    }
  });

  test('un restaurateur obtient « introuvable » sur chaque page, sans lien vers l’espace', async ({
    page,
  }) => {
    const owner = await createAccount('adm-resto');
    await logIn(page, owner);
    await expect(page.getByRole('link', { name: 'Espace administrateur' })).toHaveCount(0);

    for (const path of ['/fr/admin', '/fr/admin/mfa', ...PERMISSION_PAGES, `/fr/admin/users/${owner.id}`]) {
      await expectNotFound(page, path);
    }
  });

  test('un administrateur sans permission n’ouvre que l’accueil, vide', async ({ page }) => {
    const bare = await createAdmin('adm-sans');
    await openAdmin(page, bare);

    await expect(page.getByText('Aucune rubrique ne vous est ouverte.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Comptes' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Journal' })).toHaveCount(0);
    for (const path of [...PERMISSION_PAGES, `/fr/admin/users/${bare.id}`]) {
      await expectNotFound(page, path);
    }
  });

  test('avec ses permissions, un administrateur cherche un compte et lit le journal, sans rien de plus', async ({
    page,
  }) => {
    const target = await createAccount('adm-cible', { fullName: 'Kofi Mensah' });
    const reader = await createAdmin('adm-lecteur', ['users:read', 'audit:read']);
    const problems = await watchProblems(page);

    await logIn(page, reader);
    await page.getByRole('link', { name: 'Espace administrateur' }).click();
    await expect(page).toHaveURL(/\/fr\/admin\/mfa$/);
    await expectAccessible(page);
    await enrol(page);
    await expectAccessible(page);

    const nav = page.getByRole('navigation', { name: 'Navigation d’administration' });
    await nav.getByRole('link', { name: 'Comptes' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Comptes' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Liste des comptes' }).getByRole('listitem')).not.toHaveCount(0);
    expect(await page.getByRole('list', { name: 'Liste des comptes' }).getByRole('listitem').count()).toBeLessThanOrEqual(20);
    await expectAccessible(page);

    // Le texte cherché (une adresse e-mail) ne va jamais dans l'adresse de la page.
    await page.getByLabel('Nom ou adresse e-mail').fill(target.email);
    await page.getByRole('button', { name: 'Filtrer' }).click();
    await expect(page).toHaveURL(/\/fr\/admin\/users\?s=1$/);
    await expect(page.getByText('1 compte', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Nom ou adresse e-mail')).toHaveValue(target.email);

    await page.getByRole('link', { name: /Kofi Mensah/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Fiche du compte' })).toBeVisible();
    await expect(page.getByText(target.email)).toBeVisible();
    // Lecture seule : ni suspension, ni rôles.
    await expect(page.getByRole('button', { name: 'Suspendre le compte' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Rôles et permissions' })).toHaveCount(0);
    await expectAccessible(page);

    await nav.getByRole('link', { name: 'Journal' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Journal d’audit' })).toBeVisible();
    await page.getByLabel('Auteur (adresse e-mail ou identifiant)').fill(reader.email);
    await page.getByRole('button', { name: 'Filtrer' }).click();
    await expect(page).toHaveURL(/\/fr\/admin\/audit\?s=1$/);
    await expect(page.getByRole('heading', { name: 'user.mfa_enrolled' })).toBeVisible();
    await expectAccessible(page);

    // La rubrique, sans témoin, montre de nouveau tout le journal.
    await nav.getByRole('link', { name: 'Journal' }).click();
    await expect(page.getByLabel('Auteur (adresse e-mail ou identifiant)')).toHaveValue('');

    expect(await problems()).toEqual([]);
  });
});

test.describe('administration : double authentification et session', () => {
  test('à la connexion suivante, le code est redemandé ; un code faux est refusé', async ({ page }) => {
    const admin = await createAdmin('adm-mfa');
    const secret = await openAdmin(page, admin);
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/fr\/login/);

    await logIn(page, admin);
    await page.goto('/fr/admin/audit');
    await expect(page).toHaveURL(/\/fr\/admin\/mfa$/);
    await expect(page.getByText('Téléphone perdu ?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Configurer l’application' })).toHaveCount(0);

    const wrong = String((Number(totpCode(secret)) + 500_000) % 1_000_000).padStart(6, '0');
    await submitCode(page, wrong);
    await expect(page.getByText('Code incorrect ou expiré.')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/admin\/mfa$/);

    await submitCode(page, totpCode(secret));
    await expect(page).toHaveURL(/\/fr\/admin$/);
  });

  test('avec un seul facteur, la base n’ouvre rien à un administrateur qui contourne l’interface', async ({
    page,
  }) => {
    const admin = await createAdmin('adm-aal1', ['users:read', 'audit:read']);
    await openAdmin(page, admin);

    // Même compte, mot de passe seul, directement sur l'API : seule SA ligne est visible, aucun journal.
    const { signedInClient } = await import('./helpers/local-stack');
    const direct = await signedInClient(admin.email, admin.password);
    expect((await direct.from('profiles').select('id')).data).toEqual([{ id: admin.id }]);
    expect((await direct.from('audit_logs').select('id').limit(1)).data).toEqual([]);
  });

  test('la session d’un administrateur expire après 30 minutes sans activité', async ({
    page,
    context,
  }) => {
    const admin = await createAdmin('adm-inactif');
    await openAdmin(page, admin);

    await ageSession(context, 29 * 60 * 1000);
    await page.goto('/fr/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Espace administrateur' })).toBeVisible();

    await ageSession(context, 31 * 60 * 1000);
    await page.goto('/fr/admin');
    await expect(page).toHaveURL(/\/fr\/login\?.*reason=expired/);
  });
});

test.describe('administration : comptes, rôles et élévation de privilèges', () => {
  test('le superadministrateur change rôles, permissions et état ; tout est au journal', async ({
    page,
  }) => {
    const chief = await createSuperadmin('adm-super');
    const target = await createAccount('adm-promu', { fullName: 'Awa Diop' });
    const problems = await watchProblems(page);
    await openAdmin(page, chief);

    // Son propre compte ne se suspend pas.
    await page.goto(`/fr/admin/users/${chief.id}`);
    await expect(page.getByText('Vous ne pouvez pas suspendre votre propre compte.')).toBeVisible();

    await page.goto(`/fr/admin/users/${target.id}`);
    await page.getByRole('button', { name: 'Attribuer le rôle « Administrateur »' }).click();
    await confirmIn(page);
    await expect(page.getByRole('heading', { name: 'Permissions de cet administrateur' })).toBeVisible();
    expect(await rolesOf(target.id)).toEqual(['admin', 'restaurateur']);
    await expectAccessible(page);

    await page.getByLabel('Voir les comptes').check();
    await page.getByRole('button', { name: 'Enregistrer les permissions' }).click();
    await expect(page.getByText('Permissions enregistrées.')).toBeVisible();

    await page.getByRole('button', { name: 'Suspendre le compte' }).click();
    await confirmIn(page);
    await expect(page.getByText('Compte suspendu.')).toBeVisible();
    expect((await readProfile(target.id)).is_active).toBe(false);
    await page.getByRole('button', { name: 'Réactiver le compte' }).click();
    await confirmIn(page);
    await expect(page.getByText('Compte réactivé.')).toBeVisible();
    expect((await readProfile(target.id)).is_active).toBe(true);

    const { data: entries } = await db
      .from('audit_logs')
      .select('action, actor_id, before_state, after_state')
      .eq('resource_id', target.id)
      .eq('actor_id', chief.id);
    const actions = (entries ?? []).map((entry) => entry.action);
    for (const action of ['role.grant', 'permission.grant', 'user.suspend', 'user.reactivate']) {
      expect(actions).toContain(action);
    }
    const roleGrant = entries?.find((entry) => entry.action === 'role.grant');
    expect(roleGrant?.before_state).toMatchObject({ roles: ['restaurateur'] });
    expect(roleGrant?.after_state).toMatchObject({ roles: ['admin', 'restaurateur'] });

    expect(await problems()).toEqual([]);
  });

  test('ni un restaurateur ni un administrateur ne s’attribue un rôle, même en rejouant la vraie requête', async ({
    page,
    browser,
    clientIp,
  }) => {
    const chief = await createSuperadmin('adm-super-rejeu');
    const target = await createAccount('adm-rejeu-cible');
    const owner = await createAccount('adm-rejeu-resto');
    const manager = await createAdmin('adm-rejeu-admin', ['users:read', 'users:suspend']);

    await openAdmin(page, chief);
    await page.goto(`/fr/admin/users/${target.id}`);
    await page.getByRole('button', { name: 'Attribuer le rôle « Administrateur »' }).click();
    const grantRequest = await captureAction(page, () => confirmIn(page));
    await expect(page.getByText('Rôle modifié.')).toBeVisible();
    await page.getByRole('button', { name: 'Suspendre le compte' }).click();
    const statusRequest = await captureAction(page, () => confirmIn(page));
    await expect(page.getByText('Compte suspendu.')).toBeVisible();

    const open = async () => {
      const context = await browser.newContext({
        extraHTTPHeaders: { 'x-vercel-forwarded-for': clientIp },
      });
      return { context, page: await context.newPage() };
    };

    // Restaurateur : ni rôle, ni suspension.
    const asOwner = await open();
    await logIn(asOwner.page, owner);
    expect(
      await replay(asOwner.page, grantRequest, clientIp, {
        userId: owner.id,
        role: 'superadmin',
        granted: true,
      }),
    ).toContain('FORBIDDEN');
    expect(
      await replay(asOwner.page, statusRequest, clientIp, { userId: manager.id, active: false }),
    ).toContain('FORBIDDEN');
    await asOwner.context.close();

    // Administrateur : il suspend des comptes, mais n'accorde aucun rôle et ne touche pas au superadministrateur.
    const asManager = await open();
    await openAdmin(asManager.page, manager);
    expect(
      await replay(asManager.page, grantRequest, clientIp, {
        userId: manager.id,
        role: 'superadmin',
        granted: true,
      }),
    ).toContain('FORBIDDEN');
    expect(
      await replay(asManager.page, grantRequest, clientIp, {
        userId: chief.id,
        role: 'superadmin',
        granted: false,
      }),
    ).toContain('FORBIDDEN');
    expect(
      await replay(asManager.page, statusRequest, clientIp, { userId: chief.id, active: false }),
    ).toContain('FORBIDDEN');
    await asManager.page.goto(`/fr/admin/users/${chief.id}`);
    await expect(
      asManager.page.getByText('Seul un superadministrateur peut suspendre un superadministrateur.'),
    ).toBeVisible();
    await asManager.context.close();

    expect(await rolesOf(owner.id)).toEqual(['restaurateur']);
    expect(await rolesOf(manager.id)).toEqual(['admin']);
    expect(await rolesOf(chief.id)).toEqual(['superadmin']);
    expect((await readProfile(manager.id)).is_active).toBe(true);
    expect((await readProfile(chief.id)).is_active).toBe(true);
  });
});
