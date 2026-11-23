import { randomBytes } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';

// Espace restaurateur (prompt 14), de bout en bout : vrai navigateur, vrai serveur de production, vraie base, vrai stockage.
// Parcours : création d'un restaurant par l'assistant, puis d'un second (brouillon repris) ; modification ; ajout, ordre, photo
// principale et suppression de photos (préparées dans le navigateur) ; archivage après confirmation ; isolement entre deux
// restaurateurs. Les comptes d'essai sont créés avec la clé de service locale et supprimés (restaurants compris) à la fin.

const admin = adminClient();
const DAKAR = { latitude: '14.6928', longitude: '-17.4467' };

/** Comptes créés par CE test (chaque travailleur de Playwright a son propre module : le nettoyage ne touche jamais les données d'un autre). */
const mine: TestAccount[] = [];

async function newAccount(label: string): Promise<TestAccount> {
  const account = await createAccount(label);
  mine.push(account);
  return account;
}

test.afterEach(async () => {
  // Un restaurant n'est jamais supprimé par l'application : l'essai nettoie ses données avec la clé de service, restaurants
  // (et leurs fichiers) avant les comptes (un propriétaire ne se supprime pas tant qu'il a des restaurants).
  for (const account of mine.splice(0)) {
    const { data: restaurants } = await admin.from('restaurants').select('id').eq('owner_id', account.id);
    for (const restaurant of restaurants ?? []) {
      const id = restaurant.id as string;
      const list = await admin.storage.from('restaurant-photos').list(id, { limit: 100 });
      const paths = (list.data ?? []).map((item) => `${id}/${item.name}`);
      if (paths.length > 0) await admin.storage.from('restaurant-photos').remove(paths);
      await admin.from('subscriptions').delete().eq('restaurant_id', id);
      await admin.from('restaurants').delete().eq('id', id);
    }
  }
  await deleteCreatedAccounts();
});

async function restaurantsOf(owner: TestAccount) {
  const { data, error } = await admin
    .from('restaurants')
    .select('id, name, slug, status, is_publicly_visible, owner_id, neighborhood, phone_country_code, phone_number, latitude, longitude, archived_at, timezone, subscriptions(status)')
    .eq('owner_id', owner.id)
    .order('created_at', { ascending: true });
  expect(error).toBeNull();
  return data ?? [];
}

async function photosOf(restaurantId: string) {
  const { data, error } = await admin
    .from('restaurant_photos')
    .select('id, storage_path, thumbnail_path, position, is_primary, width, height, content_type, byte_size, alt_text')
    .eq('restaurant_id', restaurantId)
    .order('position', { ascending: true });
  expect(error).toBeNull();
  return data ?? [];
}

/** Photo de téléphone simulée : grande image JPEG (1600 × 1200) à contenu varié, que le navigateur doit réduire. */
async function phonePhoto(label: string): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const noise = randomBytes(1600 * 1200 * 3);
  const buffer = await sharp(noise, { raw: { width: 1600, height: 1200, channels: 3 } }).blur(8).jpeg({ quality: 92 }).toBuffer();
  return { name: `${label}.jpg`, mimeType: 'image/jpeg', buffer };
}

async function pickAndWait(locator: Locator, label: string) {
  await locator.selectOption({ label });
}

async function openNewRestaurant(page: Page) {
  await page.getByTestId('add-restaurant').first().click();
  await expect(page).toHaveURL(/\/fr\/dashboard\/restaurants\/new$/);
  await expect(page.getByText('Étape 1 sur 4').first()).toBeVisible();
}

async function next(page: Page) {
  await page.getByRole('button', { name: 'Suivant' }).click();
}

async function fillIdentity(page: Page, name: string) {
  await page.getByLabel(/Nom du restaurant/).fill(name);
  await next(page);
  await expect(page.getByRole('heading', { name: 'Contact' })).toBeVisible();
}

async function fillContact(page: Page) {
  await pickAndWait(page.getByLabel('Indicatif du pays'), 'Sénégal (+221)');
  await page.getByLabel(/Téléphone et WhatsApp/).fill('77 123 45 67');
  await next(page);
  await expect(page.getByRole('heading', { name: 'Lieu' })).toBeVisible();
}

async function fillPlace(page: Page) {
  await pickAndWait(page.getByLabel('Pays', { exact: true }), 'Sénégal');
  await expect(page.getByLabel('Région', { exact: true })).toBeVisible();
  await pickAndWait(page.getByLabel('Région', { exact: true }), 'Dakar');
  await expect(page.getByLabel('Département', { exact: true })).toBeVisible();
  await pickAndWait(page.getByLabel('Département', { exact: true }), 'Pikine');
  await expect(page.getByLabel('Arrondissement', { exact: true })).toBeVisible();
  await page.getByLabel('Arrondissement', { exact: true }).selectOption({ index: 1 });
  await page.getByLabel(/Quartier/).fill('Médina');
  await next(page);
  await expect(page.getByRole('heading', { name: 'Position GPS' })).toBeVisible();
}

async function fillPosition(page: Page) {
  await page.locator('#geo-point-latitude').fill(DAKAR.latitude);
  await page.locator('#geo-point-longitude').fill(DAKAR.longitude);
}

async function createRestaurant(page: Page, name: string) {
  await openNewRestaurant(page);
  await fillIdentity(page, name);
  await fillContact(page);
  await fillPlace(page);
  await fillPosition(page);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page).toHaveURL(/\/fr\/dashboard\/restaurants\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

async function expectImagesLoaded(page: Page, count: number) {
  const images = page.locator('[data-photo-id] img');
  await expect(images).toHaveCount(count);
  for (let index = 0; index < count; index++) {
    await expect(images.nth(index)).toHaveJSProperty('complete', true);
    expect(await images.nth(index).evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
}

test.describe('espace restaurateur : parcours complet', () => {
  test('création de deux restaurants, modification, photos (ajout, ordre, principale, suppression) et archivage', async ({ page }) => {
    const account = await newAccount('restaurateur');
    await logIn(page, account);

    await test.step('tableau de bord sans restaurant : état vide illustré et bouton d’ajout bien visible', async () => {
      await expect(page.getByRole('heading', { name: 'Aucun restaurant pour l’instant' })).toBeVisible();
      await expect(page.getByTestId('add-restaurant')).toBeVisible();
    });

    await test.step('premier restaurant : quatre étapes, puis fiche en attente de paiement', async () => {
      await createRestaurant(page, 'Chez Awa E2E');

      await expect(page.getByText('Paiement attendu')).toBeVisible();
      await expect(page.getByText('Abonnement en attente')).toBeVisible();
      await expect(page.getByText('Votre restaurant sera visible après le paiement de l’abonnement.')).toBeVisible();

      const [first] = await restaurantsOf(account);
      expect(first).toMatchObject({
        name: 'Chez Awa E2E',
        owner_id: account.id,
        status: 'pending_payment',
        is_publicly_visible: false,
        neighborhood: 'Médina',
        phone_country_code: '221',
        phone_number: '771234567',
        timezone: 'Africa/Dakar',
      });
      expect(Number(first?.latitude)).toBeCloseTo(14.6928, 5);
      expect(Number(first?.longitude)).toBeCloseTo(-17.4467, 5);
      expect(first?.slug).toMatch(/^chez-awa-e2e-[a-z0-9]{6}$/);
      const subscription = Array.isArray(first?.subscriptions) ? first?.subscriptions[0] : first?.subscriptions;
      expect(subscription?.status).toBe('pending');
    });

    await test.step('second restaurant : le brouillon est repris après un rechargement, puis supprimé', async () => {
      await page.goto('/fr/dashboard');
      await expect(page.getByRole('heading', { name: 'Chez Awa E2E' })).toBeVisible();

      await openNewRestaurant(page);
      await fillIdentity(page, 'Maquis du Port E2E');
      await expect.poll(async () => (await admin.from('restaurant_drafts').select('step, data').eq('owner_id', account.id).maybeSingle()).data?.step).toBe(2);

      await page.reload();
      await expect(page.getByText('Votre brouillon a été repris.')).toBeVisible();
      await expect(page.getByText('Étape 2 sur 4').first()).toBeVisible();
      await page.getByRole('button', { name: 'Retour' }).click();
      await expect(page.getByLabel(/Nom du restaurant/)).toHaveValue('Maquis du Port E2E');
      await next(page);

      await fillContact(page);
      await fillPlace(page);
      await fillPosition(page);
      await page.getByRole('button', { name: 'Enregistrer' }).click();
      await expect(page).toHaveURL(/\/fr\/dashboard\/restaurants\/[0-9a-f-]{36}$/);
      await expect(page.getByRole('heading', { level: 1, name: 'Maquis du Port E2E' })).toBeVisible();

      const rows = await restaurantsOf(account);
      expect(rows.map((row) => row.name)).toEqual(['Chez Awa E2E', 'Maquis du Port E2E']);
      expect(rows[0]?.id).not.toBe(rows[1]?.id);
      expect(rows[0]?.slug).not.toBe(rows[1]?.slug);
      // Chacun a sa fiche et son abonnement ; le brouillon de l'assistant a été effacé.
      for (const row of rows) {
        const subscription = Array.isArray(row.subscriptions) ? row.subscriptions[0] : row.subscriptions;
        expect(subscription?.status).toBe('pending');
      }
      const draft = await admin.from('restaurant_drafts').select('owner_id').eq('owner_id', account.id);
      expect(draft.data).toEqual([]);

      await page.goto('/fr/dashboard');
      await expect(page.getByRole('article')).toHaveCount(2);
    });

    const [first] = await restaurantsOf(account);
    const firstId = first?.id as string;

    await test.step('modification : mêmes champs et mêmes validations, le slug ne change pas', async () => {
      await page.goto(`/fr/dashboard/restaurants/${firstId}`);
      await page.getByRole('link', { name: 'Modifier' }).click();
      await expect(page).toHaveURL(new RegExp(`/restaurants/${firstId}/edit$`));

      await page.getByLabel(/Nom du restaurant/).fill('');
      await next(page);
      await expect(page.getByText('Ce champ est obligatoire.')).toBeVisible();
      await page.getByLabel(/Nom du restaurant/).fill('Chez Awa Rénové');
      await page.getByRole('button', { name: 'Position GPS' }).click();
      await page.locator('#geo-point-latitude').fill('14.7');
      await page.getByRole('button', { name: 'Enregistrer' }).click();

      await expect(page).toHaveURL(new RegExp(`/restaurants/${firstId}$`));
      await expect(page.getByRole('heading', { level: 1, name: 'Chez Awa Rénové' })).toBeVisible();
      const [updated] = await restaurantsOf(account);
      expect(updated).toMatchObject({ name: 'Chez Awa Rénové', slug: first?.slug, status: 'pending_payment', is_publicly_visible: false });
      expect(Number(updated?.latitude)).toBeCloseTo(14.7, 5);
    });

    await test.step('photos : ajout multiple (réduites et converties dans le navigateur), affichage par adresses signées', async () => {
      const files = [await phonePhoto('a'), await phonePhoto('b'), await phonePhoto('c')];
      await page.locator('input[type="file"]').setInputFiles(files);

      await expect(page.getByText('Photos ajoutées.')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText('3 sur 8 photos')).toBeVisible();
      await expectImagesLoaded(page, 3);

      const photos = await photosOf(firstId);
      expect(photos).toHaveLength(3);
      expect(photos.map((photo) => photo.is_primary)).toEqual([true, false, false]);
      for (const photo of photos) {
        expect(photo.content_type).toBe('image/webp');
        expect(photo.width).toBeLessThanOrEqual(1200);
        expect(photo.byte_size).toBeLessThan(200 * 1024);
        // Texte alternatif généré à partir du nom du restaurant.
        expect(photo.alt_text).toBe('Chez Awa Rénové');
        expect(photo.thumbnail_path).not.toBeNull();
      }
      // Les deux fichiers de chaque photo sont dans le stockage, sous le dossier du restaurant.
      const list = await admin.storage.from('restaurant-photos').list(firstId, { limit: 100 });
      expect(list.data).toHaveLength(6);
    });

    await test.step('un fichier qui n’est pas une image est refusé sans rien enregistrer', async () => {
      await page.locator('input[type="file"]').setInputFiles({
        name: 'virus.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from('MZ\x90\x00 ceci est un exécutable renommé en .jpg'),
      });

      await expect(page.getByText('Cette image ne peut pas être lue.')).toBeVisible();
      expect(await photosOf(firstId)).toHaveLength(3);
    });

    await test.step('réordonnancement : « Reculer » la première photo', async () => {
      const before = await photosOf(firstId);
      await page.getByRole('button', { name: 'Reculer la photo' }).first().click();

      await expect.poll(async () => (await photosOf(firstId)).map((photo) => photo.id)).toEqual([before[1]?.id, before[0]?.id, before[2]?.id]);
      await expect(page.locator('[data-photo-id]').first()).toHaveAttribute('data-photo-id', before[1]?.id as string);
    });

    await test.step('photo principale : une seule à la fois', async () => {
      await page.getByRole('button', { name: 'Choisir comme principale' }).first().click();

      // Après le réordonnancement, la première photo (celle qu'on vient de choisir) devient la principale : elle seule.
      await expect.poll(async () => (await photosOf(firstId)).map((photo) => photo.is_primary)).toEqual([true, false, false]);
      await expect(page.getByText('Photo principale')).toHaveCount(1);
    });

    await test.step('suppression d’une photo après confirmation : la ligne et les deux fichiers disparaissent', async () => {
      const before = await photosOf(firstId);
      const victim = before[2];
      await page.getByRole('button', { name: 'Supprimer' }).nth(2).click();
      await page.getByRole('button', { name: 'Non, garder' }).click();
      expect(await photosOf(firstId)).toHaveLength(3);

      await page.getByRole('button', { name: 'Supprimer' }).nth(2).click();
      await page.getByRole('button', { name: 'Oui, supprimer' }).click();

      await expect(page.getByText('2 sur 8 photos')).toBeVisible();
      const after = await photosOf(firstId);
      expect(after.map((photo) => photo.id)).not.toContain(victim?.id);
      const list = await admin.storage.from('restaurant-photos').list(firstId, { limit: 100 });
      const names = (list.data ?? []).map((item) => `${firstId}/${item.name}`);
      expect(names).not.toContain(victim?.storage_path);
      expect(names).not.toContain(victim?.thumbnail_path);
      expect(names).toHaveLength(4);
      await expect(page.locator('[data-photo-id]')).toHaveCount(2);
    });

    await test.step('maximum de huit photos : le neuvième envoi est refusé', async () => {
      const files = await Promise.all(Array.from({ length: 7 }, (_, index) => phonePhoto(`x${index}`)));
      await page.locator('input[type="file"]').setInputFiles(files);
      await expect(page.getByText('Le nombre maximal de photos est atteint.')).toBeVisible();
      expect(await photosOf(firstId)).toHaveLength(2);

      await page.locator('input[type="file"]').setInputFiles(files.slice(0, 6));
      await expect(page.getByText('8 sur 8 photos')).toBeVisible({ timeout: 90_000 });
      expect(await photosOf(firstId)).toHaveLength(8);
      await expect(page.getByRole('button', { name: 'Ajouter des photos' })).toBeDisabled();
    });

    await test.step('archivage : confirmation explicite, puis le restaurant est archivé (jamais effacé)', async () => {
      await page.getByRole('button', { name: 'Archiver', exact: true }).click();
      await page.getByRole('button', { name: 'Non, garder' }).click();
      expect((await restaurantsOf(account))[0]?.status).toBe('pending_payment');

      await page.getByRole('button', { name: 'Archiver', exact: true }).click();
      await page.getByRole('button', { name: 'Oui, archiver' }).click();

      await expect(page.getByText('Archivé', { exact: true })).toBeVisible();
      await expect(page.getByText('Ce restaurant est archivé. Il n’est plus visible.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Modifier' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Ajouter des photos' })).toHaveCount(0);
      const [archived] = await restaurantsOf(account);
      expect(archived).toMatchObject({ status: 'archived', is_publicly_visible: false });
      expect(archived?.archived_at).not.toBeNull();

      // L'archivage est consigné dans le journal d'audit (action, ressource, acteur ; jamais de donnée personnelle).
      const audit = await admin.from('audit_logs').select('action, resource_type, outcome, actor_id').eq('resource_id', firstId).eq('action', 'restaurant.archive');
      expect(audit.data).toEqual([{ action: 'restaurant.archive', resource_type: 'restaurant', outcome: 'success', actor_id: account.id }]);

      // Un restaurant archivé n'est plus modifiable : la page de modification l'explique.
      await page.goto(`/fr/dashboard/restaurants/${firstId}/edit`);
      await expect(page.getByText('Ce restaurant ne peut plus être modifié.')).toBeVisible();

      // Le tableau de bord le garde, avec son statut, après les autres restaurants.
      await page.goto('/fr/dashboard');
      const cards = page.getByRole('article');
      await expect(cards).toHaveCount(2);
      await expect(cards.last()).toContainText('Archivé');
    });
  });

  test('la validation de chaque étape protège le parcours (champs obligatoires, numéro, lieu, position)', async ({ page }) => {
    const account = await newAccount('restaurateur');
    await logIn(page, account);
    await openNewRestaurant(page);

    await next(page);
    await expect(page.getByText('Ce champ est obligatoire.')).toBeVisible();
    await expect(page.getByText('Étape 1 sur 4').first()).toBeVisible();
    await page.getByLabel(/Nom du restaurant/).fill('Test étapes');
    await next(page);

    await next(page);
    await expect(page.getByText('Choisissez le pays du numéro.')).toBeVisible();
    await pickAndWait(page.getByLabel('Indicatif du pays'), 'Sénégal (+221)');
    await page.getByLabel(/Téléphone et WhatsApp/).fill('12');
    await next(page);
    await expect(page.getByText('Numéro invalide. Tapez seulement les chiffres.')).toBeVisible();
    await page.getByLabel(/Téléphone et WhatsApp/).fill('77 123 45 67');
    await next(page);

    await next(page);
    await expect(page.getByText('Étape 3 sur 4').first()).toBeVisible();
    await expect(page.getByText('Ce champ est obligatoire.').first()).toBeVisible();
    await fillPlace(page);

    await page.locator('#geo-point-latitude').fill('99');
    await page.locator('#geo-point-longitude').fill('-17.4467');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByText('Étape 4 sur 4').first()).toBeVisible();
    expect(await restaurantsOf(account)).toHaveLength(0);
  });

  test('un restaurateur ne voit ni n’ouvre le restaurant d’un autre : « introuvable »', async ({ page, browser }) => {
    const owner = await newAccount('proprietaire');
    const other = await newAccount('autre');
    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    await logIn(ownerPage, owner);
    await createRestaurant(ownerPage, 'Restaurant privé E2E');
    const [restaurant] = await restaurantsOf(owner);
    const id = restaurant?.id as string;
    await ownerContext.close();

    await logIn(page, other);
    await expect(page.getByRole('heading', { name: 'Aucun restaurant pour l’instant' })).toBeVisible();
    await expect(page.getByText('Restaurant privé E2E')).toHaveCount(0);
    for (const path of [`/fr/dashboard/restaurants/${id}`, `/fr/dashboard/restaurants/${id}/edit`]) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(404);
      await expect(page.getByText('Restaurant privé E2E')).toHaveCount(0);
    }
    const unchanged = await restaurantsOf(owner);
    expect(unchanged[0]).toMatchObject({ name: 'Restaurant privé E2E', status: 'pending_payment' });
  });

  test('accessibilité : tableau de bord vide, chaque étape de l’assistant, fiche avec photos, confirmation d’archivage', async ({ page }) => {
    const account = await newAccount('restaurateur');
    await logIn(page, account);
    const violations = async () => (await new AxeBuilder({ page }).analyze()).violations;

    // Tableau de bord sans restaurant (état vide illustré).
    await expect(page.getByTestId('add-restaurant')).toBeVisible();
    expect(await violations()).toEqual([]);

    // Les quatre étapes de l'assistant.
    await openNewRestaurant(page);
    expect(await violations()).toEqual([]);
    await fillIdentity(page, 'Accessible E2E');
    expect(await violations()).toEqual([]);
    await fillContact(page);
    expect(await violations()).toEqual([]);
    await fillPlace(page);
    expect(await violations()).toEqual([]);
    await fillPosition(page);
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page).toHaveURL(/\/fr\/dashboard\/restaurants\/[0-9a-f-]{36}$/);

    // Fiche avec photos, fenêtre de confirmation de l'archivage, puis tableau de bord avec une carte.
    await page.locator('input[type="file"]').setInputFiles([await phonePhoto('p1'), await phonePhoto('p2')]);
    await expect(page.getByText('Photos ajoutées.')).toBeVisible({ timeout: 60_000 });
    await expectImagesLoaded(page, 2);
    expect(await violations()).toEqual([]);
    await page.getByRole('button', { name: 'Archiver', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await violations()).toEqual([]);
    await page.getByRole('button', { name: 'Non, garder' }).click();
    await page.goto('/fr/dashboard');
    await expect(page.getByRole('article')).toHaveCount(1);
    expect(await violations()).toEqual([]);
  });

  test('sans connexion, les pages des restaurants renvoient vers la connexion', async ({ page }) => {
    for (const path of ['/fr/dashboard/restaurants/new', '/fr/dashboard/restaurants/00000000-0000-4000-8000-000000000000']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/fr\/login/);
    }
  });
});
