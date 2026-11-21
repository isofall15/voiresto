import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hmacHex, normalizeIdentifier } from '../../src/lib/security/hash';
import {
  createAccount,
  deleteCreatedAccounts,
  logIn,
  openLogin,
  submitLoginAndWait,
} from './helpers/accounts';
import { expect, test, TEST_PASSWORD, uniqueEmail } from './helpers/fixtures';
import { submitSignUp } from './helpers/signup-flow';
import { adminClient, hmacKey, waitForCode } from './helpers/local-stack';

// Les journaux du VRAI serveur (celui que lance Playwright, scripts/e2e-server.mjs) ne contiennent ni adresse e-mail, ni mot
// de passe, ni code de vérification, même quand des erreurs surviennent (limite de débit, entrée refusée). Même contrôle sur
// le journal d'audit de la base.
const SERVER_LOG = join(process.cwd(), 'node_modules', '.cache', 'e2e-server.log');
const admin = adminClient();

test('journaux du serveur et journal d’audit : aucune donnée personnelle', async ({
  page,
  clientIp,
}) => {
  // Deux inscriptions complètes (chacune peut être rejouée, voir helpers/signup-flow.ts), six essais de code et un blocage :
  // plafond relevé en conséquence (une exécution normale dure une minute environ).
  test.setTimeout(480_000);
  test.skip(
    !existsSync(SERVER_LOG),
    'Journal du serveur absent : un serveur déjà lancé (sans scripts/e2e-server.mjs) a été réutilisé.',
  );
  const first = uniqueEmail('journaux-a');
  const second = uniqueEmail('journaux-b');
  const secretCodes: string[] = [];

  async function startSignUp(email: string, onRequest?: (body: string) => void) {
    await page.goto('/fr/signup');
    await expect(page.getByRole('button', { name: 'Créer mon compte' })).toBeEnabled();
    await page.locator('#signup-full-name').fill('Nom Journal Test');
    await page.locator('#signup-email').fill(email);
    await page.locator('#signup-phone').fill('+221 76 555 44 33');
    await page.locator('#signup-password').fill(TEST_PASSWORD);
    await page.locator('#signup-confirm-password').fill(TEST_PASSWORD);
    const posted = page.waitForRequest(
      (request) => request.method() === 'POST' && request.headers()['next-action'] !== undefined,
    );
    await submitSignUp(page);
    const request = await posted;
    onRequest?.(request.postData() ?? '');
    await expect(page).toHaveURL(/\/fr\/verify-email$/);
    // Page prête (hydratée) : on ne saisit rien avant, la saisie serait perdue à l'hydratation.
    await expect(page.getByRole('button', { name: 'Valider' })).toBeEnabled();
  }

  let signUpBody = '';
  const signUpRequest = { url: '', action: '', type: '' };

  // 1. Inscription, puis six essais : cinq codes erronés et un blocage (limite de débit journalisée).
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] && !signUpRequest.url) {
      signUpRequest.url = request.url();
      signUpRequest.action = request.headers()['next-action'] ?? '';
      signUpRequest.type = request.headers()['content-type'] ?? 'text/plain;charset=UTF-8';
    }
  });
  await startSignUp(first, (body) => (signUpBody = body));
  const real = await waitForCode(first);
  secretCodes.push(real);
  for (let attempt = 0; attempt < 6; attempt++) {
    await page.getByLabel('Code de vérification').fill(String(300001 + attempt * 111));
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText(attempt < 5 ? /Code incorrect/ : /Trop d’essais/)).toBeVisible();
  }

  // 2. Entrée refusée par le serveur : la même requête d'inscription, avec une adresse invalide (rejouée sans le navigateur).
  const invalid = await page.request.post(signUpRequest.url, {
    headers: {
      'next-action': signUpRequest.action,
      'content-type': signUpRequest.type,
      'x-vercel-forwarded-for': clientIp,
    },
    data: signUpBody.replace(first, 'pas-une-adresse'),
  });
  expect(await invalid.text()).toContain('VALIDATION');

  // 3. Parcours réussi avec une autre adresse (écrit les entrées d'audit « inscription » et « adresse vérifiée »).
  await startSignUp(second);
  const code = await waitForCode(second);
  secretCodes.push(code);
  await page.getByLabel('Code de vérification').fill(code);
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page).toHaveURL(/\/fr\/dashboard$/);

  // Le journal du serveur : il existe, il contient des événements (le contrôle n'est pas vide), et rien de personnel.
  await page.waitForTimeout(800);
  const log = readFileSync(SERVER_LOG, 'utf8');
  expect(log).toContain('request_rejected');
  for (const forbidden of [
    'exemple.test',
    first.split('@')[0] ?? first,
    second.split('@')[0] ?? second,
    TEST_PASSWORD,
    'Nom Journal Test',
    '221765554433',
    '+221 76 555',
    ...secretCodes,
  ]) {
    expect(log, `le journal contient « ${forbidden.slice(0, 12)}… »`).not.toContain(forbidden);
  }

  // Le journal d'audit : les deux événements existent, sans donnée personnelle.
  const audit = await admin
    .from('audit_logs')
    .select('*')
    .in('action', ['user.signup_requested', 'user.email_verified'])
    .order('occurred_at', { ascending: false })
    .limit(20);
  expect(audit.error).toBeNull();
  const actions = (audit.data ?? []).map((row: { action: string }) => row.action);
  expect(actions).toContain('user.signup_requested');
  expect(actions).toContain('user.email_verified');
  const serializedAudit = JSON.stringify(audit.data);
  for (const forbidden of ['exemple.test', TEST_PASSWORD, 'Nom Journal Test', '221765554433']) {
    expect(serializedAudit).not.toContain(forbidden);
  }

  // Nettoyage.
  for (const email of [first, second]) {
    const profile = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    if (profile.data?.id) await admin.auth.admin.deleteUser(profile.data.id as string);
  }
});

// Connexion, échecs répétés, déconnexion et modification du profil (prompt 11) : même contrôle sur le journal du vrai serveur
// et sur le journal d'audit. Le compte visé par les échecs n'y est désigné que par une EMPREINTE de son adresse.
test('connexion, échecs répétés, déconnexion et profil : journaux du serveur et audit sans donnée personnelle', async ({
  page,
}) => {
  test.setTimeout(240_000);
  test.skip(
    !existsSync(SERVER_LOG),
    'Journal du serveur absent : un serveur déjà lancé (sans scripts/e2e-server.mjs) a été réutilisé.',
  );
  const startedAt = new Date().toISOString();
  const wrongPassword = 'Mauvais-2026-journal';
  const target = await createAccount('journaux-cible', { fullName: 'Cible Journal Test' });
  const owner = await createAccount('journaux-titulaire', {
    fullName: 'Nom Connexion Test',
    phone: '+221765554433',
  });

  try {
    // 1. Cinq échecs sur le même compte (le cinquième est le dernier autorisé : audit « échecs répétés »), puis un sixième bloqué.
    await openLogin(page);
    for (let attempt = 1; attempt <= 5; attempt++) {
      await submitLoginAndWait(page, target.email, wrongPassword);
      await expect(page.getByText('Adresse e-mail ou mot de passe incorrect.')).toBeVisible();
    }
    await submitLoginAndWait(page, target.email, wrongPassword);
    await expect(page.getByText(/Trop de tentatives/)).toBeVisible();

    // 2. Connexion réussie d'un autre compte, modification de son profil, déconnexion.
    await logIn(page, owner);
    await page.getByRole('link', { name: 'Mon profil' }).click();
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
    await page.locator('#profile-full-name').fill('Nom Modifie Journal');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Vos informations sont enregistrées.')).toBeVisible();
    await page.getByRole('link', { name: 'Retour au tableau de bord' }).click();
    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/\/fr\/login$/);

    // Le journal du serveur : il contient des événements (le contrôle n'est pas vide), et rien de personnel.
    await page.waitForTimeout(800);
    const log = readFileSync(SERVER_LOG, 'utf8');
    expect(log).toContain('request_rejected');
    for (const forbidden of [
      'exemple.test',
      target.email.split('@')[0] ?? target.email,
      owner.email.split('@')[0] ?? owner.email,
      TEST_PASSWORD,
      wrongPassword,
      'Cible Journal Test',
      'Nom Connexion Test',
      'Nom Modifie Journal',
      '221765554433',
      '+221 76 555',
    ]) {
      expect(log, `le journal contient « ${forbidden.slice(0, 12)}… »`).not.toContain(forbidden);
    }

    // Le journal d'audit : les quatre événements existent, sans donnée personnelle.
    const audit = await admin
      .from('audit_logs')
      .select('action, actor_id, ip_hash, after_state')
      .in('action', [
        'user.signed_in',
        'user.signed_out',
        'user.login_failed_repeatedly',
        'profile.update',
      ])
      .gte('occurred_at', startedAt)
      .limit(200);
    expect(audit.error).toBeNull();
    const rows = (audit.data ?? []) as Array<{
      action: string;
      actor_id: string | null;
      ip_hash: string | null;
      after_state: Record<string, unknown> | null;
    }>;
    for (const action of ['user.signed_in', 'user.signed_out', 'profile.update']) {
      const mine = rows.filter((row) => row.action === action && row.actor_id === owner.id);
      expect(mine, action).toHaveLength(1);
      expect(mine[0]?.ip_hash ?? '', action).toMatch(/^[0-9a-f]{64}$/);
    }

    // « Échecs répétés » : une seule entrée pour le couple visé (le sixième essai, bloqué, n'en ajoute pas), qui désigne le
    // compte par l'empreinte de son adresse (clé du serveur de test), jamais par l'adresse.
    const subjectHash = hmacHex(hmacKey(), `login-subject:${normalizeIdentifier(target.email)}`);
    const repeated = rows.filter(
      (row) => row.action === 'user.login_failed_repeatedly' && row.after_state?.subjectHash === subjectHash,
    );
    expect(repeated).toHaveLength(1);
    expect(repeated[0]?.actor_id).toBeNull();

    const serializedAudit = JSON.stringify(rows);
    for (const forbidden of [
      'exemple.test',
      TEST_PASSWORD,
      wrongPassword,
      'Nom Connexion Test',
      'Nom Modifie Journal',
      '221765554433',
    ]) {
      expect(serializedAudit).not.toContain(forbidden);
    }
  } finally {
    await deleteCreatedAccounts();
  }
});
