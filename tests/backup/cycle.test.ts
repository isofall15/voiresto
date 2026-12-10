import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSupabase } from '../../scripts/lib/supabase-cli.mjs';
import { ageVersion, decryptFile, generateIdentity } from '../../scripts/backup/lib/age.mjs';
import { countRows, localDatabaseUrl, queryRows } from '../../scripts/backup/lib/database.mjs';
import { extractArchive, MANIFEST_FILE } from '../../scripts/backup/lib/archive.mjs';
import { parseManifest } from '../../scripts/backup/lib/manifest.mjs';
import { createBackup } from '../../scripts/backup/backup.mjs';
import { restoreBackup } from '../../scripts/backup/restore.mjs';
import { localSupabase, type LocalSupabase } from '../supabase/helpers';

// CYCLE COMPLET sur la base LOCALE (« npm run test:backup », CI : dernier test du job de base de données) :
//   données d'essai → sauvegarde chiffrée → PERTE TOTALE (réinitialisation sans données) → restauration → preuves :
//   comptages identiques au manifeste, relations intactes, connexion d'un compte, recherche, archive illisible sans la clé.
// Le test VIDE la base locale (il simule une perte totale) puis la restaure : elle retrouve son contenu d'avant. Il exige
// l'outil « age » (variables AGE_BIN et AGE_KEYGEN_BIN, ou le PATH) et Docker : il ÉCHOUE, sans jamais se sauter, s'ils manquent.
const noSession = { auth: { persistSession: false, autoRefreshToken: false } } as const;
const ORIGIN = { lat: -33.0, lng: 80.0 };
const runId = randomUUID().slice(0, 8);
const password = `Essai-${randomUUID()}`;
const email = `sauvegarde-${runId}@exemple.test`;

let local: LocalSupabase;
let admin: SupabaseClient;
let workDir: string;
let identityFile: string;
let recipient: string;
let archive: { file: string; sha256: string; tables: number; totalRows: number };
let ownerId = '';
const restaurantIds: string[] = [];

async function createRestaurant(index: number, name: string, countryId: string, location: Record<string, string>) {
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: ownerId,
      slug: `sauvegarde-${runId}-${index}`,
      name,
      country_id: countryId,
      ...location,
      neighborhood: 'Plateau',
      phone_country_code: '221',
      phone_number: `77${String(2000000 + index)}`,
      latitude: ORIGIN.lat + index * 0.001,
      longitude: ORIGIN.lng,
    })
    .select('id')
    .single();
  expect(inserted.error, `création de « ${name} »`).toBeNull();
  const id = inserted.data?.id as string;
  restaurantIds.push(id);
  const subscription = await admin
    .from('subscriptions')
    .update({
      status: 'active',
      amount_minor: 3000,
      currency_code: 'XOF',
      started_at: new Date(Date.now() - 86_400_000).toISOString(),
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    })
    .eq('restaurant_id', id);
  expect(subscription.error, 'activation de l’abonnement').toBeNull();
  const activation = await admin.from('restaurants').update({ status: 'active' }).eq('id', id);
  expect(activation.error, 'activation du restaurant').toBeNull();
}

/** Les services de la pile (Auth, API) redémarrent après une réinitialisation : on attend qu'ils répondent. */
async function waitForServices(): Promise<void> {
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      const auth = await fetch(`${local.url}/auth/v1/health`, { headers: { apikey: local.anonKey } });
      const rest = await fetch(`${local.url}/rest/v1/countries?select=id&limit=1`, { headers: { apikey: local.anonKey } });
      if (auth.status === 200 && rest.status === 200) return;
    } catch {
      // Service pas encore prêt.
    }
    if (Date.now() > deadline) throw new Error('Les services locaux ne répondent pas après la réinitialisation.');
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

beforeAll(async () => {
  if (ageVersion() === null) {
    throw new Error(
      "L'outil « age » est introuvable : l'installer (https://age-encryption.org) ou renseigner AGE_BIN et AGE_KEYGEN_BIN. " +
        'En intégration continue : scripts/backup/install-age.sh.',
    );
  }
  local = localSupabase();
  admin = createClient(local.url, local.serviceKey, noSession);
  workDir = mkdtempSync(join(tmpdir(), 'voiresto-cycle-'));
  identityFile = join(workDir, 'cle-privee-essai.txt');
  recipient = generateIdentity({ output: identityFile });

  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error, 'lecture du Sénégal (données de départ chargées ?)').toBeNull();
  const chain = await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']);
  expect(chain.error, 'lecture de la localisation de Dakar').toBeNull();
  const idOf = (code: string) => (chain.data ?? []).find((row) => row.code === code)?.id as string;
  const location = { region_id: idOf('SN01'), department_id: idOf('SN0101'), arrondissement_id: idOf('SN010101') };

  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: 'Essai Sauvegarde' },
  });
  ownerId = created.data.user?.id ?? '';
  expect(ownerId, 'création du compte d’essai').not.toBe('');
  for (const [index, name] of ['Cycle Un', 'Cycle Deux', 'Cycle Trois'].entries()) {
    await createRestaurant(index + 1, name, country.data?.id as string, location);
  }
}, 180_000);

afterAll(async () => {
  try {
    if (restaurantIds.length > 0) {
      await admin.from('subscriptions').delete().in('restaurant_id', restaurantIds);
      await admin.from('restaurants').delete().in('id', restaurantIds);
    }
    if (ownerId) await admin.auth.admin.deleteUser(ownerId);
  } finally {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  }
}, 120_000);

describe('sauvegarde chiffrée de la base locale', () => {
  it('produit un fichier chiffré qui ne contient aucune donnée lisible', async () => {
    archive = await createBackup({
      target: { local: true },
      recipient,
      outDir: join(workDir, 'sauvegardes'),
      source: { tool: 'essai' },
    });
    const bytes = readFileSync(archive.file);

    expect(archive.tables).toBeGreaterThan(20);
    expect(archive.totalRows).toBeGreaterThan(1000);
    // Rien de lisible : ni l'adresse du compte d'essai, ni une instruction SQL, ni le début d'une archive tar.
    expect(bytes.includes(Buffer.from(email))).toBe(false);
    expect(bytes.includes(Buffer.from('COPY '))).toBe(false);
    expect(bytes.includes(Buffer.from('INSERT INTO'))).toBe(false);
    expect(bytes.subarray(0, 21).toString('latin1')).toBe('age-encryption.org/v1');
  }, 300_000);

  it('laisse le dossier de sortie propre : un seul fichier, aucun dossier de travail en clair', async () => {
    expect(readdirSync(join(workDir, 'sauvegardes'))).toEqual([archive.file.split(/[\\/]/).pop()]);
  });
});

describe('une sauvegarde inutilisable est refusée avant toute écriture', () => {
  const target = () => localDatabaseUrl();

  it('refuse une mauvaise clé privée', async () => {
    const otherKey = join(workDir, 'autre-cle.txt');
    generateIdentity({ output: otherKey });

    await expect(
      restoreBackup({ archive: archive.file, identityFile: otherKey, url: target(), workRoot: workDir }),
    ).rejects.toThrow(/déchiffrement/);
  }, 60_000);

  it('refuse une archive modifiée (un octet changé)', async () => {
    const tampered = join(workDir, 'modifiee.tar.age');
    const bytes = readFileSync(archive.file);
    const middle = Math.floor(bytes.length / 2);
    bytes.writeUInt8(bytes.readUInt8(middle) ^ 0xff, middle);
    writeFileSync(tampered, bytes);

    await expect(
      restoreBackup({ archive: tampered, identityFile, url: target(), workRoot: workDir }),
    ).rejects.toThrow(/déchiffrement/);
  }, 60_000);

  it('refuse la production sans autorisation, avant même de lire l’archive', async () => {
    await expect(
      restoreBackup({
        archive: archive.file,
        identityFile,
        url: 'postgresql://postgres.eutxftaxcrzyassmeufg:essai@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
        confirmRef: 'eutxftaxcrzyassmeufg',
        workRoot: workDir,
      }),
    ).rejects.toThrow(/PRODUCTION/);
  }, 60_000);
});

describe('perte totale puis restauration', () => {
  it('rend toutes les données : comptages, relations, connexion et recherche', async () => {
    const manifest = parseManifest(await readManifest());
    expect(Object.keys(manifest.rows)).not.toContain('auth.sessions');
    expect(Object.keys(manifest.rows)).not.toContain('auth.refresh_tokens');
    expect(manifest.rows['auth.users']).toBeGreaterThanOrEqual(1);
    expect(manifest.rows['public.restaurants']).toBeGreaterThanOrEqual(3);

    // PERTE TOTALE : la base est reconstruite à partir des migrations, SANS aucune donnée (ni comptes, ni géographie).
    const reset = runSupabase(['db', 'reset', '--no-seed'], { retries: 2, delayMs: 10_000 });
    expect(reset.status, reset.stderr.slice(-500)).toBe(0);
    await waitForServices();
    const lost = await admin.auth.admin.listUsers();
    expect(lost.data.users.find((user) => user.id === ownerId), 'le compte doit avoir disparu').toBeUndefined();

    const result = await restoreBackup({ archive: archive.file, identityFile, url: localDatabaseUrl(), workRoot: workDir });
    expect(result.kind).toBe('local');
    expect(result.tables).toBe(archive.tables);
    expect(result.totalRows).toBe(archive.totalRows);

    // 1. Comptages : chaque table a retrouvé exactement ses lignes (déjà vérifié par la restauration, revérifié ici).
    expect(countRows({ local: true }, Object.keys(manifest.rows))).toEqual(manifest.rows);

    // 2. Relations : aucun restaurant sans propriétaire, aucun abonnement sans restaurant.
    const orphans = queryRows(
      { local: true },
      `select
         (select count(*) from public.restaurants r left join auth.users u on u.id = r.owner_id where u.id is null)::int as restaurants_without_owner,
         (select count(*) from public.subscriptions s left join public.restaurants r on r.id = s.restaurant_id where r.id is null)::int as subscriptions_without_restaurant,
         (select count(*) from public.restaurants r left join public.countries c on c.id = r.country_id where c.id is null)::int as restaurants_without_country`,
    );
    expect(orphans).toEqual([{ restaurants_without_owner: 0, subscriptions_without_restaurant: 0, restaurants_without_country: 0 }]);

    // 3. Connexion : le compte retrouvé se connecte avec son ancien mot de passe (le condensé a été restauré).
    const client = createClient(local.url, local.anonKey, noSession);
    const signedIn = await client.auth.signInWithPassword({ email, password });
    expect(signedIn.error, 'connexion avec le mot de passe d’origine').toBeNull();
    expect(signedIn.data.user?.id).toBe(ownerId);

    // 4. Recherche : les restaurants actifs sont retrouvés par la recherche de proximité (API publique).
    const anon = createClient(local.url, local.anonKey, noSession);
    const found = await anon.rpc('search_nearby_restaurants', { p_latitude: ORIGIN.lat, p_longitude: ORIGIN.lng });
    expect(found.error, 'recherche de proximité').toBeNull();
    const names = ((found.data ?? []) as { name: string }[]).map((row) => row.name);
    expect(names).toEqual(expect.arrayContaining(['Cycle Un', 'Cycle Deux', 'Cycle Trois']));
  }, 600_000);

  it('est rejouable : une seconde restauration sur la même base donne le même résultat', async () => {
    const again = await restoreBackup({ archive: archive.file, identityFile, url: localDatabaseUrl(), workRoot: workDir });

    expect(again.totalRows).toBe(archive.totalRows);
  }, 300_000);
});

/** Manifeste de l'archive : déchiffré à part, uniquement pour lire les comptages attendus. */
async function readManifest(): Promise<string> {
  const directory = mkdtempSync(join(workDir, 'lecture-'));
  decryptFile({ input: archive.file, output: join(directory, 'archive.tar'), identityFile });
  extractArchive(directory);
  return readFileSync(join(directory, MANIFEST_FILE), 'utf8');
}
