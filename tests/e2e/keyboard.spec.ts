import type { Locator, Page } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import { archiveRestaurantsOf, createPayableRestaurant, type PayableRestaurant } from './helpers/payments';

// Navigation au clavier seul (prompt 27) : chaque commande est atteinte par la touche Tab et son emplacement se voit ; les
// formulaires, les interrupteurs et les fenêtres de confirmation s'utilisent sans souris ni doigt.

const admin = adminClient();

let owner: TestAccount;
let restaurant: PayableRestaurant;

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(120_000);
  owner = await createAccount(`clavier-${testInfo.project.name}`);
  restaurant = await createPayableRestaurant(owner, `clavier${testInfo.project.name}`);
  const lunch = await admin.from('menu_categories').select('id').eq('restaurant_id', restaurant.id).eq('kind', 'lunch').single();
  expect(lunch.error).toBeNull();
  const hours = { start_time: '11:00', end_time: '15:00', is_active: true };
  expect((await admin.from('menu_categories').update(hours).eq('id', lunch.data?.id)).error).toBeNull();
});

test.afterAll(async () => {
  if (owner) await archiveRestaurantsOf(owner);
  await deleteCreatedAccounts().catch(() => undefined);
});

test.describe.configure({ mode: 'default' });

/**
 * Parcourt la page à la touche Tab. Rend les commandes visibles qui n'ont jamais été atteintes et celles dont
 * l'emplacement n'est pas dessiné (aucun contour ni ombre).
 */
async function tabThrough(page: Page) {
  const total = await page.evaluate(() => {
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]';
    const wanted = [...document.querySelectorAll<HTMLElement>(selector)].filter(
      (element) =>
        element.checkVisibility({ visibilityProperty: true }) &&
        element.getAttribute('tabindex') !== '-1' &&
        !(element as HTMLButtonElement).disabled &&
        // Un groupe de boutons radio ne reçoit qu'une fois la touche Tab (les flèches y circulent).
        !(element instanceof HTMLInputElement && element.type === 'radio' && !element.checked),
    );
    wanted.forEach((element, index) => element.setAttribute('data-tab', String(index)));
    return wanted.length;
  });
  expect(total, page.url()).toBeGreaterThan(0);

  const reached = new Set<string>();
  const unseen: string[] = [];
  for (let step = 0; step < total + 10 && reached.size < total; step += 1) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement | null;
      const index = element?.getAttribute('data-tab');
      if (!element || index == null) return null;
      const style = getComputedStyle(element);
      const drawn = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
      return { index, drawn, name: element.getAttribute('aria-label') || element.innerText || element.id };
    });
    if (!focused) continue;
    reached.add(focused.index);
    if (!focused.drawn) unseen.push(focused.name.trim());
  }

  const missed = await page.evaluate(
    (found) =>
      [...document.querySelectorAll<HTMLElement>('[data-tab]')]
        .filter((element) => !found.includes(element.getAttribute('data-tab')!))
        .map((element) => (element.getAttribute('aria-label') || element.innerText || element.id).trim()),
    [...reached],
  );
  return { missed, unseen };
}

/** Avance à la touche Tab jusqu'à la commande voulue. */
async function tabTo(page: Page, target: Locator) {
  for (let step = 0; step < 80; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

test('pages publiques et de connexion : tout s’atteint au clavier et l’emplacement se voit', async ({ page }) => {
  for (const path of ['/fr', '/fr/search', '/fr/login', '/fr/signup', '/fr/forgot-password', '/ar/login', '/fr/offline']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // La page est prête : ses commandes ne sont plus inactives.
    await page.waitForLoadState('networkidle');
    expect(await tabThrough(page), path).toEqual({ missed: [], unseen: [] });
  }
});

test('espace restaurateur : tout s’atteint au clavier et l’emplacement se voit', async ({ page }) => {
  await logIn(page, owner);
  const base = `/fr/dashboard/restaurants/${restaurant.id}`;
  for (const path of ['/fr/dashboard', base, `${base}/menus`, `${base}/menus/new`, '/fr/dashboard/profile']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await tabThrough(page), path.replace(restaurant.id, ':id')).toEqual({ missed: [], unseen: [] });
  }
});

test('connexion, interrupteur et fenêtre de confirmation sans souris', async ({ page }) => {
  await page.goto('/fr/login');
  const email = page.locator('#login-email');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeEnabled();
  await tabTo(page, email);
  await page.keyboard.type(owner.email);
  await tabTo(page, page.locator('#login-password'));
  await page.keyboard.type(owner.password);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/fr\/dashboard$/);

  // Interrupteur du déjeuner : la barre d'espace l'inverse.
  await page.goto(`/fr/dashboard/restaurants/${restaurant.id}/menus`);
  const service = page.getByRole('switch', { name: 'Déjeuner : Service activé', exact: true });
  await expect(service).toBeEnabled();
  await expect(service).toHaveAttribute('aria-checked', 'true');
  await tabTo(page, service);
  await page.keyboard.press('Space');
  await expect(service).toHaveAttribute('aria-checked', 'false');

  // Fenêtre d'archivage : Entrée l'ouvre, le focus y reste, Échap la ferme et revient au bouton.
  await page.goto(`/fr/dashboard/restaurants/${restaurant.id}`);
  const open = page.getByRole('button', { name: 'Archiver', exact: true });
  await expect(open).toBeEnabled();
  await tabTo(page, open);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const outside = () =>
    page.evaluate(() => {
      const element = document.activeElement;
      return Boolean(element && element !== document.body && !element.closest('dialog'));
    });
  for (let step = 0; step < 6; step += 1) {
    expect(await outside(), 'le focus ne passe jamais derrière la fenêtre').toBe(false);
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
});

test('menu du téléphone : s’ouvre et se suit au clavier', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'le menu repliable n’existe que sur téléphone');
  await page.goto('/fr');
  const header = page.getByRole('banner');
  await tabTo(page, header.locator('summary'));
  await page.keyboard.press('Enter');
  const link = header.getByRole('navigation', { name: 'Navigation du menu' }).getByRole('link', { name: 'Recherche' });
  await expect(link).toBeVisible();
  await tabTo(page, link);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/fr\/search$/);
});
