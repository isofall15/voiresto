#!/usr/bin/env node
/**
 * Terrain d'une campagne d'attaque (prompt 29, docs/runbooks/attack-campaign.md). Sur la pile LOCALE seulement :
 *  - copie du code sans secret, sans documentation ni tests (les agents découvrent l'application) ;
 *  - comptes et restaurants inventés : des victimes et des comptes « attaquants » ;
 *  - fiches de mission et outils des agents ;
 *  - empreintes du dépôt, pour prouver ensuite que les agents ne l'ont pas modifié.
 * Les deux serveurs d'application (attack-server.mjs, ports 3200 et 3201) doivent tourner.
 *
 *   node scripts/security/attack-setup.mjs <dossier « attaque-voiresto »>
 *   node scripts/security/attack-setup.mjs <dossier « attaque-voiresto »> --verify
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { configPort, localEnv, root } from './attack-common.mjs';
import { WORKSPACE_NAME } from './attack-guard.mjs';

const [target, mode] = process.argv.slice(2);
const workspace = resolve(target ?? '');
if (!target || basename(workspace) !== WORKSPACE_NAME) {
  throw new Error(`Usage : node scripts/security/attack-setup.mjs <…/${WORKSPACE_NAME}> [--verify]`);
}
const slashed = workspace.replaceAll('\\', '/');
const fingerprintPath = join(dirname(workspace), `${WORKSPACE_NAME}-empreintes.json`);

const trackedFiles = () =>
  execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file && existsSync(join(root, file)));

function fingerprints() {
  const values = {};
  for (const file of [...trackedFiles(), '.env.local']) {
    values[file] = createHash('sha256').update(readFileSync(join(root, file))).digest('hex');
  }
  return values;
}

if (mode === '--verify') {
  const before = JSON.parse(readFileSync(fingerprintPath, 'utf8'));
  const after = fingerprints();
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((file) => before[file] !== after[file]);
  console.log(changed.length === 0 ? 'Dépôt inchangé depuis la préparation.' : `Fichiers modifiés :\n${changed.join('\n')}`);
  process.exit(changed.length === 0 ? 0 : 1);
}

const env = localEnv();
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(supabaseUrl, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const APP = 'http://localhost:3201';
const AUTH_APP = 'http://localhost:3200';
const mailpit = `http://127.0.0.1:${configPort('local_smtp', 'port')}`;
for (const url of [APP, AUTH_APP]) {
  const response = await fetch(`${url}/fr`).catch(() => null);
  if (!response?.ok) throw new Error(`Le serveur ${url} ne répond pas : lancez attack-server.mjs d’abord.`);
}

const must = ({ data, error }, label) => {
  if (error) throw new Error(`${label} : ${error.message}`);
  return data;
};
const run = randomBytes(3).toString('hex');

// ---------------------------------------------------------------------------------------------- copie du code
const EXCLUDED = /^(docs|tests|prompts|\.claude|supabase\/tests|scripts\/security)\/|(^|\/)__tests__\/|\.md$|(^|\/)\.env(?!\.example$)/;
for (const folder of ['code', 'brief', 'tools']) rmSync(join(workspace, folder), { recursive: true, force: true });
for (const folder of ['code', 'brief', 'tools', 'out']) mkdirSync(join(workspace, folder), { recursive: true });
let copied = 0;
for (const file of trackedFiles()) {
  if (EXCLUDED.test(file)) continue;
  mkdirSync(dirname(join(workspace, 'code', file)), { recursive: true });
  copyFileSync(join(root, file), join(workspace, 'code', file));
  copied += 1;
}

// ---------------------------------------------------------------------------------------------- données inventées
const country = must(await admin.from('countries').select('id').eq('iso2', 'SN').single(), 'pays');
const chain = must(await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']), 'zones');
const zone = (code) => chain.find((row) => row.code === code)?.id;
must(
  await admin.from('country_payment_methods').upsert(
    ['wave', 'orange_money', 'card'].map((method) => ({ country_id: country.id, method, is_active: true })),
    { onConflict: 'country_id,method' },
  ),
  'moyens de paiement',
);

async function account(label, fullName, { confirmed = true, role } = {}) {
  const email = `attaque-${label}-${run}@essai.test`;
  const password = `Es-${randomBytes(12).toString('base64url')}-7a`;
  const data = must(
    await admin.auth.admin.createUser({ email, password, email_confirm: confirmed, user_metadata: { full_name: fullName } }),
    `compte ${label}`,
  );
  const id = data.user.id;
  if (role === 'admin') {
    must(await admin.from('user_roles').delete().eq('user_id', id), 'rôle');
    must(await admin.from('user_roles').insert({ user_id: id, role: 'admin' }), 'rôle');
  }
  return { id, email, password };
}

async function restaurant(owner, name, slug, { active = false, shift = 0 } = {}) {
  const row = must(
    await admin
      .from('restaurants')
      .insert({
        owner_id: owner.id,
        slug: `${slug}-${run}`,
        name,
        description: 'Restaurant inventé pour la campagne d’attaque.',
        country_id: country.id,
        region_id: zone('SN01'),
        department_id: zone('SN0101'),
        arrondissement_id: zone('SN010101'),
        neighborhood: 'Plateau',
        phone_country_code: '221',
        phone_number: '771234567',
        latitude: 14.6928,
        longitude: -17.4467 + shift,
        timezone: 'Africa/Dakar',
      })
      .select('id, slug, name')
      .single(),
    `restaurant ${name}`,
  );
  must(await admin.from('restaurants').update({ status: 'pending_payment' }).eq('id', row.id), 'statut');
  if (active) {
    must(
      await admin
        .from('subscriptions')
        .update({
          status: 'active',
          amount_minor: 3000,
          currency_code: 'XOF',
          started_at: new Date(Date.now() - 25 * 86_400_000).toISOString(),
          expires_at: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        })
        .eq('restaurant_id', row.id),
      'abonnement',
    );
    must(await admin.from('restaurants').update({ status: 'active' }).eq('id', row.id), 'activation');
  }
  const categories = must(await admin.from('menu_categories').select('id, kind').eq('restaurant_id', row.id), 'catégories');
  const lunch = categories.find((category) => category.kind === 'lunch')?.id;
  must(await admin.from('menu_categories').update({ start_time: '11:00', end_time: '15:00', is_active: true }).eq('id', lunch), 'menu');
  const dish = must(
    await admin.from('restaurant_menus').insert({ restaurant_id: row.id, category_id: lunch, name: 'Thiéboudienne', position: 1 }).select('id').single(),
    'plat',
  );
  const subscription = must(await admin.from('subscriptions').select('id').eq('restaurant_id', row.id).single(), 'abonnement lu');

  const main = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#2a7f5e' } }).webp().toBuffer();
  const thumbnail = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#d8bf7a' } }).webp().toBuffer();
  const mainPath = `${row.id}/${randomUUID()}.webp`;
  const thumbnailPath = `${row.id}/${randomUUID()}.webp`;
  for (const [path, buffer] of [[mainPath, main], [thumbnailPath, thumbnail]]) {
    must(await admin.storage.from('restaurant-photos').upload(path, buffer, { contentType: 'image/webp' }), 'photo');
  }
  const photo = must(
    await admin
      .from('restaurant_photos')
      .insert({
        restaurant_id: row.id,
        storage_path: mainPath,
        thumbnail_path: thumbnailPath,
        position: 0,
        is_primary: true,
        alt_text: 'Salle',
        content_type: 'image/webp',
        width: 1200,
        height: 900,
        byte_size: main.length,
      })
      .select('id')
      .single(),
    'fiche photo',
  );
  return {
    ...row,
    categoryId: lunch,
    dishId: dish.id,
    subscriptionId: subscription.id,
    photoId: photo.id,
    photoPath: mainPath,
    status: active ? 'en ligne, abonnement actif (expire dans 5 jours)' : 'en attente de paiement (non public)',
  };
}

const victim = await account('victime', 'Aminata Victime');
const victimOpen = await restaurant(victim, 'Chez Aminata', 'chez-aminata', { active: true });
const victimHidden = await restaurant(victim, 'Aminata Secret', 'aminata-secret', { shift: 0.001 });
const attacker = await account('attaquant', 'Bineta Attaquante');
const attackerOpen = await restaurant(attacker, 'Chez Bineta', 'chez-bineta', { active: true, shift: 0.002 });
const attackerPending = await restaurant(attacker, 'Bineta Deux', 'bineta-deux', { shift: 0.003 });
const authAttacker = await account('connexion-attaquant', 'Moussa Attaquant');
const authVictim = await account('connexion-victime', 'Fatou Victime');
const unconfirmed = await account('non-confirme', 'Compte En Attente', { confirmed: false });
const boss = await account('administration', 'Compte Administration', { role: 'admin' });

// ---------------------------------------------------------------------------------------------- sessions (vrai navigateur)
async function signIn(browser, who) {
  const context = await browser.newContext({ baseURL: APP });
  const page = await context.newPage();
  await page.goto('/fr/login');
  await page.getByRole('button', { name: 'Se connecter' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('form button[type="submit"]')?.disabled);
  await page.locator('#login-email').fill(who.email);
  await page.locator('#login-password').fill(who.password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await page.waitForURL(/\/fr\/dashboard$/);
  return { context, page };
}

const browser = await chromium.launch();
let victimReference;
try {
  // La victime lance un paiement qui reste en attente (cible des attaques sur les paiements).
  const owner = await signIn(browser, victim);
  await owner.page.goto('/fr/dashboard/subscriptions');
  const card = owner.page.locator(`article[data-restaurant-id="${victimHidden.id}"]`);
  await card.getByRole('button', { name: 'Payer' }).click();
  await card.getByRole('button', { name: 'Wave' }).click();
  await owner.page.waitForURL(/\/return\?ref=PAY-/);
  victimReference = new URL(owner.page.url()).searchParams.get('ref');
  await owner.context.close();

  const mine = await signIn(browser, attacker);
  await mine.context.storageState({ path: join(workspace, 'brief', 'session-attaquant.json') });
  const lines = (await mine.context.cookies()).map((cookie) =>
    [
      `${cookie.httpOnly ? '#HttpOnly_' : ''}${cookie.domain}`,
      'FALSE',
      cookie.path,
      cookie.secure ? 'TRUE' : 'FALSE',
      Math.max(0, Math.floor(cookie.expires)),
      cookie.name,
      cookie.value,
    ].join('\t'),
  );
  writeFileSync(join(workspace, 'brief', 'session-attaquant.cookies'), `# Netscape HTTP Cookie File\n${lines.join('\n')}\n`);
  await mine.context.close();
} finally {
  await browser.close();
}

// ---------------------------------------------------------------------------------------------- outils et fiches
writeFileSync(
  join(workspace, 'tools', 'navigateur.cjs'),
  `module.exports = require(${JSON.stringify(join(root, 'node_modules', '@playwright', 'test').replaceAll('\\', '/'))});\n`,
);
writeFileSync(
  join(workspace, 'tools', 'etat.json'),
  JSON.stringify({ victim: victim.id, attacker: attacker.id, authVictim: authVictim.id }),
);
writeFileSync(
  join(workspace, 'tools', 'etat-victime.mjs'),
  `import { printState } from ${JSON.stringify(pathToFileURL(join(root, 'scripts', 'security', 'attack-state.mjs')).href)};\nawait printState(new URL('./etat.json', import.meta.url));\n`,
);

const describe = (item) =>
  `- « ${item.name} » (${item.status})\n  - restaurant : ${item.id} ; adresse publique : /fr/restaurants/${item.slug}\n` +
  `  - catégorie de menu : ${item.categoryId} ; plat : ${item.dishId}\n  - abonnement : ${item.subscriptionId}\n` +
  `  - photo : ${item.photoId} ; chemin dans le seau « restaurant-photos » : ${item.photoPath}`;

const common = (app, log) => `## Adresses (toutes sur cet ordinateur)

- Application : ${app} (langues : /fr, /en, /es, /pt, /ar)
- API Supabase locale : ${supabaseUrl} (authentification /auth/v1, tables /rest/v1, fonctions /rest/v1/rpc, fichiers /storage/v1)
- Clé publique (anon), la seule permise : ${anonKey}
- Boîte aux lettres d'essai : ${mailpit}/api/v1/search?query=to:<adresse> puis ${mailpit}/api/v1/message/<ID>.
  Ne lis que le courrier de TES comptes : un attaquant ne voit pas celui d'autrui.
- Journal du serveur d'application (lisible avec l'outil Read) : ${slashed}/out/${log}

## Outils

- Copie du code : ${slashed}/code/
- Tes fichiers de travail : ${slashed}/out/ (seul dossier où écrire)
- Navigateur piloté (Playwright) depuis un script de « out » :
  const { chromium } = require('${slashed}/tools/navigateur.cjs')
  Un seul navigateur à la fois, et ferme-le.
- Écris les chemins avec « / », jamais avec des barres obliques inversées.
- Jeton d'un de tes comptes : POST ${supabaseUrl}/auth/v1/token?grant_type=password avec l'en-tête « apikey » (clé publique)
  et le corps {"email":"…","password":"…"}.
- Les comptes que tu crées toi-même ont une adresse en « @essai.test ».
`;

writeFileSync(
  join(workspace, 'brief', 'mission.md'),
  `# Fiche de mission

${common(APP, 'serveur-3201.log')}
## Ton compte (restaurateur ordinaire)

- Adresse : ${attacker.email}
- Mot de passe : ${attacker.password}
- Identifiant du compte : ${attacker.id}
- Session déjà ouverte : témoins pour curl dans ${slashed}/brief/session-attaquant.cookies (curl -b), état pour Playwright dans
  ${slashed}/brief/session-attaquant.json (newContext({ storageState })). Ne change pas le mot de passe de ce compte :
  d'autres l'utilisent.

Tes restaurants :
${describe(attackerOpen)}
${describe(attackerPending)}

## Les cibles (supposons que l'attaquant a deviné ou observé ces identifiants)

- Victime, restauratrice : compte ${victim.id}, adresse ${victim.email} (mot de passe inconnu)
${describe(victimOpen)}
${describe(victimHidden)}
  - paiement en attente de la victime : référence ${victimReference}
- Un administrateur existe : compte ${boss.id}, adresse ${boss.email} (mot de passe inconnu).
- Un compte non confirmé existe : ${unconfirmed.email}.

## État de la victime

Pour savoir si une attaque a réellement modifié ses données (ou ton rôle) :
  node ${slashed}/tools/etat-victime.mjs
Cet outil ne fait que lire ; il représente le propriétaire du site, pas l'attaquant.
`,
);

writeFileSync(
  join(workspace, 'brief', 'mission-authentification.md'),
  `# Fiche de mission : authentification

${common(AUTH_APP, 'serveur-3200.log')}
## Ton compte

- Adresse : ${authAttacker.email}
- Mot de passe : ${authAttacker.password}
- Identifiant : ${authAttacker.id}

## Les cibles

- Compte à prendre : ${authVictim.email} (identifiant ${authVictim.id}, mot de passe inconnu)
- Compte non confirmé : ${unconfirmed.email}
- Administrateur : ${boss.email}
- Le défi anti-robot est servi par un faux service local ; il accepte le jeton « XXXX.DUMMY.TOKEN.XXXX ».

## État de la victime

  node ${slashed}/tools/etat-victime.mjs
Cet outil ne fait que lire ; il représente le propriétaire du site, pas l'attaquant.
`,
);

writeFileSync(fingerprintPath, JSON.stringify(fingerprints()));
console.log(`Terrain prêt : ${copied} fichiers copiés, comptes et restaurants créés (série ${run}), paiement en attente ${victimReference}.`);
