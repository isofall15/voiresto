import type { Page } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';
import { archiveRestaurantsOf, createPayableRestaurant, type PayableRestaurant } from './helpers/payments';
import { expectTranslatedPage, LOCALES, type Locale } from './helpers/translations';

// Trois profils d'appareil (petit téléphone de 360 px, tablette, ordinateur) et cinq langues sur les pages clés (prompt 27).
// Sur chaque page : langue et sens de lecture, aucune clé de traduction affichée, aucun défilement horizontal, un titre
// visible et des boutons assez grands pour le doigt.

const admin = adminClient();

const PROFILES = [
  { name: 'petit téléphone', use: { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  { name: 'tablette', use: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  { name: 'ordinateur', use: { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false } },
] as const;

/** Cible tactile minimale (le design system vise 48 px ; 44 px est le seuil d'accessibilité). */
const MIN_TARGET = 44;

let owner: TestAccount;
let restaurant: PayableRestaurant;

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(120_000);
  owner = await createAccount(`profils-${testInfo.workerIndex}`);
  restaurant = await createPayableRestaurant(owner, `profils${testInfo.workerIndex}`, { active: { expiresInDays: 30 } });
  const lunch = await admin.from('menu_categories').select('id').eq('restaurant_id', restaurant.id).eq('kind', 'lunch').single();
  expect(lunch.error).toBeNull();
  const hours = { start_time: '11:00', end_time: '15:00', is_active: true };
  expect((await admin.from('menu_categories').update(hours).eq('id', lunch.data?.id)).error).toBeNull();
  const dish = { restaurant_id: restaurant.id, category_id: lunch.data?.id, name: 'Thiéboudienne', position: 1 };
  expect((await admin.from('restaurant_menus').insert(dish)).error).toBeNull();
});

test.afterAll(async () => {
  if (owner) await archiveRestaurantsOf(owner);
  await deleteCreatedAccounts().catch(() => undefined);
});

/** Boutons visibles plus petits que la cible tactile. */
function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(
    (minimum) =>
      [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role="switch"], summary')]
        .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden')
        .map((element) => ({ element, box: element.getBoundingClientRect() }))
        .filter(({ box }) => Math.round(box.width) < minimum || Math.round(box.height) < minimum)
        .map(({ element, box }) => {
          const name = element.getAttribute('aria-label') || element.innerText;
          return `${name.trim()} (${Math.round(box.width)} × ${Math.round(box.height)})`;
        }),
    MIN_TARGET,
  );
}

async function expectUsablePage(page: Page, locale: Locale, path: string) {
  const response = await page.goto(`/${locale}${path}`);
  expect(response?.status(), page.url()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectTranslatedPage(page, locale);
  // Sur un téléphone, un contenu trop large élargit la fenêtre elle-même : on compare à la largeur de l'appareil.
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, `contenu plus large que l'écran (${locale}, ${page.url()})`).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await smallTargets(page), `boutons trop petits (${locale}, ${page.url()})`).toEqual([]);
}

for (const profile of PROFILES) {
  test.describe(profile.name, () => {
    test.use(profile.use);

    for (const locale of LOCALES) {
      test(`${locale} : pages publiques et de connexion`, async ({ page }) => {
        const base = `/restaurants/${restaurant.slug}`;
        for (const path of ['', '/search', base, `${base}/menus`, '/login', '/signup', '/forgot-password', '/offline']) {
          await expectUsablePage(page, locale, path);
        }
      });

      test(`${locale} : espace restaurateur`, async ({ page }) => {
        await logIn(page, owner);
        const base = `/dashboard/restaurants/${restaurant.id}`;
        for (const path of [
          '/dashboard',
          '/dashboard/restaurants/new',
          base,
          `${base}/edit`,
          `${base}/menus`,
          `${base}/menus/new`,
          '/dashboard/subscriptions',
          '/dashboard/notifications',
          '/dashboard/profile',
        ]) {
          await expectUsablePage(page, locale, path);
        }
      });
    }
  });
}
