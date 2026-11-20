import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, TEST_PASSWORD, uniqueEmail } from './helpers/fixtures';
import { submitSignUp } from './helpers/signup-flow';
import { adminClient, waitForCode } from './helpers/local-stack';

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
