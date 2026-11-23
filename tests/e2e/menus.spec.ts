import { randomBytes, randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient, signedInClient } from './helpers/local-stack';

// Gestion des menus (prompt 15), de bout en bout : vrai navigateur, vrai serveur de production, vraie base, vrai stockage.
// Parcours : horaires (dont fin le lendemain), activation d'un service, QUINZE menus créés dans une catégorie puis refus du seizième,
// désactivation d'un menu et d'un service, modification avec photo carrée et description mise en forme, réordonnancement, suppression
// (fichiers compris, audit). Un restaurateur ne gère pas les menus d'un autre. Les comptes d'essai et leurs données sont supprimés.

const admin = adminClient();
const BUCKET = 'menu-photos';

/** Comptes créés par CE test (chaque travailleur de Playwright a son propre module : le nettoyage ne touche jamais les données d'un autre). */
const mine: TestAccount[] = [];

async function newAccount(label: string): Promise<TestAccount> {
  const account = await createAccount(label);
  mine.push(account);
  return account;
}

test.afterEach(async () => {
  for (const account of mine.splice(0)) {
    const { data: restaurants } = await admin.from('restaurants').select('id').eq('owner_id', account.id);
    for (const restaurant of restaurants ?? []) {
      const id = restaurant.id as string;
      const list = await admin.storage.from(BUCKET).list(id, { limit: 100 });
      const paths = (list.data ?? []).map((item) => `${id}/${item.name}`);
      if (paths.length > 0) await admin.storage.from(BUCKET).remove(paths);
      await admin.from('restaurant_menus').delete().eq('restaurant_id', id);
      await admin.from('subscriptions').delete().eq('restaurant_id', id);
      await admin.from('restaurants').delete().eq('id', id);
    }
  }
  await deleteCreatedAccounts();
});

/** Restaurant du compte, créé directement avec la clé de service (le parcours de création est celui du prompt 14). */
async function createRestaurantFor(owner: TestAccount, name: string): Promise<string> {
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error).toBeNull();
  const { data, error } = await admin
    .from('restaurants')
    .insert({
      owner_id: owner.id,
      slug: `menus-e2e-${randomUUID().slice(0, 8)}`,
      name,
      country_id: country.data!.id as string,
      neighborhood: 'Médina',
      phone_country_code: '221',
      phone_number: '771234567',
      latitude: 14.6937,
      longitude: -17.4441,
      timezone: 'Africa/Dakar',
    })
    .select('id')
    .single();
  expect(error).toBeNull();
  return data!.id as string;
}

async function categoryRow(restaurantId: string, kind: string) {
  const { data, error } = await admin
    .from('menu_categories')
    .select('id, start_time, end_time, is_active')
    .eq('restaurant_id', restaurantId)
    .eq('kind', kind)
    .single();
  expect(error).toBeNull();
  return data as { id: string; start_time: string | null; end_time: string | null; is_active: boolean };
}

async function menusOf(restaurantId: string, kind = 'lunch') {
  const category = await categoryRow(restaurantId, kind);
  const { data, error } = await admin
    .from('restaurant_menus')
    .select('id, name, description, is_active, position, photo_path, thumbnail_path')
    .eq('category_id', category.id)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });
  expect(error).toBeNull();
  return data ?? [];
}

/** Photo de téléphone simulée : grande image JPEG (1600 × 1200, paysage) que le navigateur doit rogner au carré puis réduire. */
async function phonePhoto(): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const noise = randomBytes(1600 * 1200 * 3);
  const buffer = await sharp(noise, { raw: { width: 1600, height: 1200, channels: 3 } }).blur(8).jpeg({ quality: 92 }).toBuffer();
  return { name: 'plat.jpg', mimeType: 'image/jpeg', buffer };
}

const section = (page: Page, kind: string) => page.locator(`section[data-category="${kind}"]`);

async function openMenus(page: Page, restaurantId: string) {
  await page.goto(`/fr/dashboard/restaurants/${restaurantId}/menus`);
  await expect(page.getByRole('heading', { level: 1, name: 'Menus' })).toBeVisible();
  await expect(section(page, 'lunch')).toBeVisible();
}

async function addMenu(page: Page, restaurantId: string, kind: string, name: string, description = '') {
  await section(page, kind).getByTestId('add-menu').click();
  await expect(page).toHaveURL(new RegExp(`/menus/new\\?category=${kind}$`));
  await page.locator('#menu-name').fill(name);
  if (description) await page.locator('#menu-description').fill(description);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page).toHaveURL(new RegExp(`/restaurants/${restaurantId}/menus$`));
  await expect(section(page, kind).getByRole('heading', { level: 3, name })).toBeVisible();
}

test.describe('gestion des menus : parcours complet', () => {
  test('horaires, quinze menus puis refus du seizième, désactivation, modification avec photo, ordre et suppression', async ({ page }) => {
    const owner = await newAccount('restaurateur');
    const restaurantId = await createRestaurantFor(owner, 'Menus E2E');
    await logIn(page, owner);

    await test.step('depuis la fiche du restaurant : quatre blocs, un par service, avec pictogramme et compteur', async () => {
      await page.goto(`/fr/dashboard/restaurants/${restaurantId}`);
      await page.getByRole('link', { name: 'Gérer les menus' }).click();
      await expect(page).toHaveURL(new RegExp(`/restaurants/${restaurantId}/menus$`));
      for (const [kind, label] of [['breakfast', 'Petit déjeuner'], ['lunch', 'Déjeuner'], ['snack', 'Goûter'], ['dinner', 'Dîner']] as const) {
        await expect(section(page, kind).getByRole('heading', { level: 2, name: label })).toBeVisible();
        await expect(section(page, kind).locator('[data-counter]')).toHaveText('0/15');
        await expect(section(page, kind).locator('svg').first()).toBeVisible();
      }
      // Sans horaires, un service ne s'active pas.
      await expect(section(page, 'breakfast').getByRole('switch')).toBeDisabled();
      await expect(section(page, 'breakfast').getByText('Choisissez les horaires pour activer ce service.').first()).toBeVisible();
    });

    await test.step('horaires du déjeuner (11:00 à 15:00), puis activation du service', async () => {
      await page.locator('#lunch-start-hour').selectOption('11');
      await page.locator('#lunch-start-minute').selectOption('00');
      await page.locator('#lunch-end-hour').selectOption('15');
      await page.locator('#lunch-end-minute').selectOption('00');
      await expect(section(page, 'lunch').locator('[data-next-day]')).toHaveCount(0);
      await section(page, 'lunch').getByRole('button', { name: 'Enregistrer les horaires' }).click();
      await expect(section(page, 'lunch').getByText('Horaires enregistrés.')).toBeVisible();

      await expect.poll(async () => (await categoryRow(restaurantId, 'lunch')).start_time).toBe('11:00:00');
      expect((await categoryRow(restaurantId, 'lunch')).end_time).toBe('15:00:00');

      await section(page, 'lunch').getByRole('switch').click();
      await expect.poll(async () => (await categoryRow(restaurantId, 'lunch')).is_active).toBe(true);
      await expect(section(page, 'lunch').getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    });

    await test.step('dîner de 22:00 à 02:00 : l’heure de fin est celle du lendemain, expliquée par un pictogramme et un libellé court', async () => {
      await page.locator('#dinner-start-hour').selectOption('22');
      await page.locator('#dinner-start-minute').selectOption('00');
      await page.locator('#dinner-end-hour').selectOption('02');
      await page.locator('#dinner-end-minute').selectOption('00');
      const hint = section(page, 'dinner').locator('[data-next-day]');
      await expect(hint).toBeVisible();
      await expect(hint).toContainText('jusqu’au lendemain');
      await expect(hint.locator('svg')).toBeVisible();

      await section(page, 'dinner').getByRole('button', { name: 'Enregistrer les horaires' }).click();
      await expect(section(page, 'dinner').getByText('Horaires enregistrés.')).toBeVisible();
      const dinner = await categoryRow(restaurantId, 'dinner');
      expect([dinner.start_time, dinner.end_time]).toEqual(['22:00:00', '02:00:00']);
    });

    await test.step('un début égal à la fin est refusé', async () => {
      await page.locator('#snack-start-hour').selectOption('16');
      await page.locator('#snack-start-minute').selectOption('00');
      await page.locator('#snack-end-hour').selectOption('16');
      await page.locator('#snack-end-minute').selectOption('00');
      await section(page, 'snack').getByRole('button', { name: 'Enregistrer les horaires' }).click();
      await expect(section(page, 'snack').getByText('Le début et la fin doivent être différents.')).toBeVisible();
      expect((await categoryRow(restaurantId, 'snack')).start_time).toBeNull();
    });

    await test.step('QUINZE menus dans le déjeuner : le compteur monte, le bouton d’ajout est désactivé au quinzième', async () => {
      for (let index = 1; index <= 15; index++) {
        await openMenus(page, restaurantId);
        await addMenu(page, restaurantId, 'lunch', `Menu ${index}`);
        await expect(section(page, 'lunch').locator('[data-counter]')).toHaveText(`${index}/15`);
      }
      const add = section(page, 'lunch').getByTestId('add-menu');
      await expect(add).toBeDisabled();
      await expect(section(page, 'lunch').getByText('Maximum de 15 menus atteint.')).toBeVisible();
      expect(await menusOf(restaurantId)).toHaveLength(15);
      // Les autres services ne sont pas touchés.
      await expect(section(page, 'dinner').getByTestId('add-menu')).toBeEnabled();
    });

    await test.step('le SEIZIÈME est refusé : service complet dans le formulaire, et refus de la base par l’API', async () => {
      await page.goto(`/fr/dashboard/restaurants/${restaurantId}/menus/new?category=lunch`);
      await expect(page.getByRole('radio', { name: /Déjeuner/ })).toBeDisabled();
      await expect(page.getByText('complet')).toBeVisible();
      // Le déjeuner n'est pas choisissable : le service ouvert proposé par défaut est un autre.
      await expect(page.getByRole('radio', { name: /Déjeuner/ })).not.toBeChecked();

      // Même en contournant l'interface : la base refuse le seizième menu, avec la session du propriétaire.
      const client = await signedInClient(owner.email, owner.password);
      const category = await categoryRow(restaurantId, 'lunch');
      const sixteenth = await client.from('restaurant_menus').insert({ restaurant_id: restaurantId, category_id: category.id, name: 'Seizième' });
      expect(sixteenth.error?.code).toBe('23514');
      expect(await menusOf(restaurantId)).toHaveLength(15);
    });

    await test.step('désactiver temporairement un menu, puis le service, sans rien supprimer', async () => {
      await openMenus(page, restaurantId);
      const menus = await menusOf(restaurantId);
      const first = menus[0]!;
      const row = page.locator(`li[data-menu-id="${first.id}"]`);
      await row.getByRole('switch').click();
      await expect.poll(async () => (await menusOf(restaurantId))[0]?.is_active).toBe(false);
      await expect(row.getByText('Désactivé').first()).toBeVisible();
      await expect(row).toHaveAttribute('data-menu-active', 'false');

      await section(page, 'lunch').getByRole('switch').first().click();
      await expect.poll(async () => (await categoryRow(restaurantId, 'lunch')).is_active).toBe(false);
      await expect(section(page, 'lunch').getByRole('switch').first()).toHaveAttribute('aria-checked', 'false');
      expect(await menusOf(restaurantId)).toHaveLength(15);
    });

    await test.step('modifier un menu : nom, description mise en forme, photo carrée préparée dans le navigateur', async () => {
      const menus = await menusOf(restaurantId);
      const target = menus[2]!;
      await page.locator(`li[data-menu-id="${target.id}"] a[href$="/edit"]`).click();
      await expect(page).toHaveURL(new RegExp(`/menus/${target.id}/edit$`));

      await page.locator('#menu-name').fill('Thiéboudienne');
      await page.locator('#menu-description').fill('Riz au *poisson* frais\n- légumes\n- sauce piquante');
      await page.locator('input[type="file"]').setInputFiles(await phonePhoto());
      await expect(page.getByRole('img', { name: 'Thiéboudienne' })).toBeVisible();
      await page.getByRole('button', { name: 'Enregistrer' }).click();
      await expect(page).toHaveURL(new RegExp(`/restaurants/${restaurantId}/menus$`), { timeout: 60_000 });

      const updated = (await menusOf(restaurantId))[2]!;
      expect(updated).toMatchObject({ name: 'Thiéboudienne', description: 'Riz au *poisson* frais\n- légumes\n- sauce piquante' });
      expect(updated.photo_path).not.toBeNull();
      expect(updated.thumbnail_path).not.toBeNull();

      // Les deux fichiers sont carrés, WebP, légers ; la miniature fait 400 px au plus.
      for (const [path, maxWidth] of [[updated.photo_path, 1200], [updated.thumbnail_path, 400]] as const) {
        const file = await admin.storage.from(BUCKET).download(path as string);
        expect(file.error).toBeNull();
        const bytes = Buffer.from(await file.data!.arrayBuffer());
        const meta = await sharp(bytes).metadata();
        expect(meta.format).toBe('webp');
        expect(meta.width).toBe(meta.height);
        expect(meta.width).toBeLessThanOrEqual(maxWidth);
        expect(bytes.length).toBeLessThan(200 * 1024);
      }

      // La liste affiche la miniature (adresse signée) et la description mise en forme, sans HTML.
      const row = page.locator(`li[data-menu-id="${updated.id}"]`);
      const image = row.locator('img');
      await expect(image).toHaveJSProperty('complete', true);
      expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
      await expect(row.locator('strong')).toHaveText('poisson');
      await expect(row.locator('ul li')).toHaveCount(2);
    });

    await test.step('réordonner : « Descendre » le premier menu', async () => {
      const before = (await menusOf(restaurantId)).map((menu) => menu.id);
      const row = page.locator(`li[data-menu-id="${before[0]}"]`);
      await row.getByRole('button', { name: /Descendre/ }).click();

      await expect.poll(async () => (await menusOf(restaurantId)).map((menu) => menu.id).slice(0, 3)).toEqual([before[1], before[0], before[2]]);
      await expect(page.locator('section[data-category="lunch"] li[data-menu-id]').first()).toHaveAttribute('data-menu-id', before[1] as string);
    });

    await test.step('supprimer : confirmation, puis le menu, sa photo et ses deux fichiers disparaissent ; la place est libérée', async () => {
      const withPhoto = (await menusOf(restaurantId)).find((menu) => menu.photo_path !== null)!;
      await page.locator(`li[data-menu-id="${withPhoto.id}"]`).getByRole('button', { name: /Supprimer/ }).click();
      await page.getByRole('button', { name: 'Non, garder' }).click();
      expect(await menusOf(restaurantId)).toHaveLength(15);

      await page.locator(`li[data-menu-id="${withPhoto.id}"]`).getByRole('button', { name: /Supprimer/ }).click();
      await page.getByRole('button', { name: 'Oui, supprimer' }).click();

      await expect(section(page, 'lunch').locator('[data-counter]')).toHaveText('14/15');
      expect(await menusOf(restaurantId)).toHaveLength(14);
      const names = ((await admin.storage.from(BUCKET).list(restaurantId, { limit: 100 })).data ?? []).map((item) => `${restaurantId}/${item.name}`);
      expect(names).not.toContain(withPhoto.photo_path);
      expect(names).not.toContain(withPhoto.thumbnail_path);
      await expect(section(page, 'lunch').getByTestId('add-menu')).toBeEnabled();

      const audit = await admin.from('audit_logs').select('action, resource_type, outcome, actor_id').eq('resource_id', withPhoto.id);
      expect(audit.data).toEqual([{ action: 'menu.delete', resource_type: 'menu', outcome: 'success', actor_id: owner.id }]);
    });
  });

  test('un restaurateur ne gère pas les menus d’un autre : « introuvable », rien n’est modifié', async ({ page, browser }) => {
    const owner = await newAccount('proprietaire');
    const other = await newAccount('autre');
    const restaurantId = await createRestaurantFor(owner, 'Menus privés E2E');
    const category = await categoryRow(restaurantId, 'lunch');
    const inserted = await admin.from('restaurant_menus').insert({ restaurant_id: restaurantId, category_id: category.id, name: 'Menu privé' }).select('id').single();
    expect(inserted.error).toBeNull();
    const menuId = inserted.data!.id as string;

    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    await logIn(ownerPage, owner);
    await openMenus(ownerPage, restaurantId);
    await expect(section(ownerPage, 'lunch').getByRole('heading', { level: 3, name: 'Menu privé' })).toBeVisible();
    await ownerContext.close();

    await logIn(page, other);
    for (const path of [
      `/fr/dashboard/restaurants/${restaurantId}/menus`,
      `/fr/dashboard/restaurants/${restaurantId}/menus/new`,
      `/fr/dashboard/restaurants/${restaurantId}/menus/${menuId}/edit`,
    ]) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(404);
      await expect(page.getByText('Menu privé')).toHaveCount(0);
    }

    // Appels directs de l'API avec la session de l'autre restaurateur : ni lecture, ni modification, ni suppression, ni ajout.
    const client = await signedInClient(other.email, other.password);
    expect((await client.from('restaurant_menus').select('id').eq('restaurant_id', restaurantId)).data).toEqual([]);
    expect((await client.from('restaurant_menus').update({ name: 'Piraté' }).eq('id', menuId).select('id')).data).toEqual([]);
    expect((await client.from('restaurant_menus').delete().eq('id', menuId).select('id')).data).toEqual([]);
    expect((await client.from('restaurant_menus').insert({ restaurant_id: restaurantId, category_id: category.id, name: 'Intrus' })).error?.code).toBe('42501');
    expect((await client.from('menu_categories').update({ start_time: '01:00', end_time: '02:00' }).eq('id', category.id).select('id')).data).toEqual([]);

    const unchanged = await menusOf(restaurantId);
    expect(unchanged.map((menu) => menu.name)).toEqual(['Menu privé']);
    expect((await categoryRow(restaurantId, 'lunch')).start_time).toBeNull();
  });

  test('accessibilité : écran des menus (vide puis rempli) et formulaire', async ({ page }) => {
    const owner = await newAccount('restaurateur');
    const restaurantId = await createRestaurantFor(owner, 'Accessible E2E');
    const category = await categoryRow(restaurantId, 'lunch');
    await admin.from('menu_categories').update({ start_time: '22:00', end_time: '02:00', is_active: true }).eq('id', category.id);
    // Toutes les colonnes sont fournies pour chaque ligne : une insertion groupée met « nul » aux colonnes absentes.
    const seeded = await admin.from('restaurant_menus').insert([
      { restaurant_id: restaurantId, category_id: category.id, name: 'Plat un', description: '*Riz* au poisson\n- sauce', is_active: true, position: 0 },
      { restaurant_id: restaurantId, category_id: category.id, name: 'Plat deux', description: null, is_active: false, position: 1 },
    ]);
    expect(seeded.error).toBeNull();
    await logIn(page, owner);
    const violations = async () => (await new AxeBuilder({ page }).analyze()).violations;

    await openMenus(page, restaurantId);
    await expect(section(page, 'lunch').locator('[data-next-day]')).toBeVisible();
    expect(await violations()).toEqual([]);

    await section(page, 'lunch').getByRole('button', { name: /Plat deux.*Supprimer/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await violations()).toEqual([]);
    await page.getByRole('button', { name: 'Non, garder' }).click();

    await page.goto(`/fr/dashboard/restaurants/${restaurantId}/menus/new?category=snack`);
    await expect(page.locator('#menu-name')).toBeVisible();
    expect(await violations()).toEqual([]);
  });
});
