import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createAccount, deleteCreatedAccounts, logIn, type TestAccount } from './helpers/accounts';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';

// Multilinguisme (prompt 23), de bout en bout : les pages clés dans les cinq langues (attributs « lang » et « dir », titre dans la
// bonne langue, aucune clé de traduction affichée, aucun défilement horizontal), la mise en page de droite à gauche (champs saisis de
// gauche à droite, logo non inversé, flèche retournée, texte du restaurateur dans SA langue) et des captures de référence en arabe.

const admin = adminClient();
const runId = Date.now().toString(36);
const LOCALES = ['fr', 'en', 'es', 'pt', 'ar'] as const;
type Locale = (typeof LOCALES)[number];
const direction = (locale: Locale) => (locale === 'ar' ? 'rtl' : 'ltr');

type Messages = Record<string, unknown>;
const messages = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    JSON.parse(readFileSync(join(process.cwd(), 'src', 'messages', `${locale}.json`), 'utf8')) as Messages,
  ]),
) as Record<Locale, Messages>;

function text(locale: Locale, path: string): string {
  const value = path.split('.').reduce<unknown>((node, key) => (node as Messages)[key], messages[locale]);
  expect(typeof value, `${locale} : ${path}`).toBe('string');
  return value as string;
}

/** Une clé brute ressemble à « espace.cle » : on la reconnaît à son premier mot, l'un des espaces de noms des traductions. */
const RAW_KEY = new RegExp(`(?<![\\w@./-])(?:${Object.keys(messages.fr).join('|')})\\.[a-z][A-Za-z0-9_]*(?:\\.[A-Za-z0-9_]+)*`, 'g');

async function expectTranslatedPage(page: Page, locale: Locale) {
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(page.locator('html')).toHaveAttribute('dir', direction(locale));

  const shown = await page.evaluate(() => {
    const attributes = [...document.querySelectorAll('[aria-label],[placeholder],[title],[alt]')].flatMap((element) =>
      ['aria-label', 'placeholder', 'title', 'alt'].map((name) => element.getAttribute(name) ?? ''),
    );
    return [document.title, document.body.innerText, ...attributes].join('\n');
  });
  expect(shown.match(RAW_KEY), `clé de traduction affichée (${locale}, ${page.url()})`).toBeNull();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `défilement horizontal (${locale}, ${page.url()})`).toBeLessThanOrEqual(0);
}

// ---------------------------------------------------------------------------------------------------------
// Données d'essai : un restaurant public dont les textes sont en français, autour d'un point isolé.
// ---------------------------------------------------------------------------------------------------------
const ORIGINS: Record<string, { latitude: number; longitude: number }> = {
  mobile: { latitude: -50, longitude: 80 },
  desktop: { latitude: -52, longitude: 82 },
};

let owner: TestAccount;
let restaurant: { id: string; slug: string; name: string };
const DESCRIPTION = 'Cuisine maison, midi et soir.';

async function seed(project: string) {
  const origin = ORIGINS[project] ?? ORIGINS.mobile!;
  owner = await createAccount(`langues-${project}`);
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error).toBeNull();
  const slug = `langues-${project}-${runId}`;
  const name = `Chez Awa langues ${project}`;
  // Le Sénégal exige région, département et arrondissement.
  const chain = await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']);
  expect(chain.error).toBeNull();
  const idOf = (code: string) => (chain.data ?? []).find((row) => row.code === code)?.id as string;
  const inserted = await admin
    .from('restaurants')
    .insert({
      owner_id: owner.id,
      slug,
      name,
      description: DESCRIPTION,
      country_id: country.data?.id,
      region_id: idOf('SN01'),
      department_id: idOf('SN0101'),
      arrondissement_id: idOf('SN010101'),
      neighborhood: 'Plateau',
      phone_country_code: '221',
      phone_number: '771234567',
      latitude: origin.latitude,
      longitude: origin.longitude,
      timezone: 'Africa/Dakar',
    })
    .select('id')
    .single();
  expect(inserted.error).toBeNull();
  const id = inserted.data?.id as string;
  restaurant = { id, slug, name };

  const lunch = await admin.from('menu_categories').select('id').eq('restaurant_id', id).eq('kind', 'lunch').single();
  expect(lunch.error).toBeNull();
  const hours = { start_time: '11:00', end_time: '15:00', is_active: true };
  expect((await admin.from('menu_categories').update(hours).eq('id', lunch.data?.id)).error).toBeNull();
  const dish = { restaurant_id: id, category_id: lunch.data?.id, name: 'Thiéboudienne', position: 1 };
  expect((await admin.from('restaurant_menus').insert(dish)).error).toBeNull();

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
  expect(subscription.error).toBeNull();
  expect((await admin.from('restaurants').update({ status: 'active' }).eq('id', id)).error).toBeNull();
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({}, testInfo) => {
  testInfo.setTimeout(120_000);
  await seed(testInfo.project.name);
});

test.afterAll(async () => {
  if (restaurant) {
    await admin.from('restaurant_menus').delete().eq('restaurant_id', restaurant.id);
    await admin.from('subscriptions').delete().eq('restaurant_id', restaurant.id);
    await admin.from('restaurants').delete().eq('id', restaurant.id);
  }
  await deleteCreatedAccounts();
});

// ---------------------------------------------------------------------------------------------------------
// Les pages clés dans les cinq langues
// ---------------------------------------------------------------------------------------------------------
for (const locale of LOCALES) {
  test(`${locale} : accueil, recherche, restaurant, connexion et inscription`, async ({ page }) => {
    await page.goto(`/${locale}`);
    await expectTranslatedPage(page, locale);
    await expect(page.getByText(text(locale, 'home.slogan')).first()).toBeVisible();
    await expect(page.getByText(text(locale, 'home.tagline')).first()).toBeVisible();

    await page.goto(`/${locale}/search`);
    await expectTranslatedPage(page, locale);
    await expect(page.getByRole('heading', { level: 1, name: text(locale, 'search.title') })).toBeVisible();

    await page.goto(`/${locale}/restaurants/${restaurant.slug}`);
    await expectTranslatedPage(page, locale);
    await expect(page.getByRole('heading', { level: 1, name: restaurant.name })).toBeVisible();
    // Le texte du restaurateur garde SA langue et son sens, quelle que soit la langue des écrans.
    const description = page.locator('[lang="fr"][dir="ltr"]').filter({ hasText: DESCRIPTION });
    await expect(description.first()).toBeVisible();

    await page.goto(`/${locale}/login`);
    await expectTranslatedPage(page, locale);
    await expect(page.getByRole('heading', { level: 1, name: text(locale, 'auth.login.title') })).toBeVisible();

    await page.goto(`/${locale}/signup`);
    await expectTranslatedPage(page, locale);
    await expect(page.getByRole('heading', { level: 1, name: text(locale, 'auth.signup.title') })).toBeVisible();
  });
}

test('tableau de bord dans les cinq langues', async ({ page }) => {
  await logIn(page, owner);
  for (const locale of LOCALES) {
    await page.goto(`/${locale}/dashboard`);
    await expectTranslatedPage(page, locale);
    const welcome = text(locale, 'dashboard.welcome').replace('{name}', 'Awa Diop');
    await expect(page.getByRole('heading', { name: welcome })).toBeVisible();
  }
});

// ---------------------------------------------------------------------------------------------------------
// Droite à gauche
// ---------------------------------------------------------------------------------------------------------
test('arabe : la disposition s’inverse, le logo et les saisies restent de gauche à droite', async ({ page }) => {
  const width = page.viewportSize()?.width ?? 0;
  const logo = page.getByRole('banner').getByRole('img', { name: 'Voiresto' });

  await page.goto('/fr/signup');
  const left = await logo.boundingBox();
  expect((left?.x ?? width) + (left?.width ?? 0) / 2).toBeLessThan(width / 2);

  await page.goto('/ar/signup');
  const right = await logo.boundingBox();
  expect((right?.x ?? 0) + (right?.width ?? 0) / 2).toBeGreaterThan(width / 2);
  // Le logo n'est ni retourné ni déformé.
  expect(await logo.evaluate((element) => [getComputedStyle(element).transform, getComputedStyle(element).scale])).toEqual([
    'none',
    'none',
  ]);
  // Mêmes proportions (l'écran arabe est un peu agrandi pour la lisibilité : le logo grandit sans se déformer).
  const ratio = (box: typeof left) => (box?.width ?? 0) / (box?.height ?? 1);
  expect(ratio(right)).toBeCloseTo(ratio(left), 1);

  for (const field of ['#signup-email', '#signup-phone', '#signup-password', '#signup-confirm-password']) {
    await expect(page.locator(field)).toHaveCSS('direction', 'ltr');
  }
  await expect(page.locator('#signup-full-name')).toHaveCSS('direction', 'rtl');

  await page.goto(`/ar/restaurants/${restaurant.slug}`);
  const back = page.getByRole('link', { name: text('ar', 'publicPages.restaurant.backToSearch') });
  expect(await back.locator('svg').evaluate((element) => getComputedStyle(element).scale)).toMatch(/^-1/);
});

// ---------------------------------------------------------------------------------------------------------
// Captures de référence en arabe (comparaison de régression). Les références ont été produites sous Windows : le rendu des
// polices diffère sous Linux, où ces captures sont sautées (les vérifications ci-dessus, elles, tournent partout).
// ---------------------------------------------------------------------------------------------------------
for (const [name, path] of [
  ['connexion', '/ar/login'],
  ['inscription', '/ar/signup'],
  ['mot-de-passe-oublie', '/ar/forgot-password'],
] as const) {
  test(`arabe : capture de référence « ${name} »`, async ({ page }, testInfo) => {
    test.skip(process.platform !== 'win32', 'références produites sous Windows seulement');
    test.skip(testInfo.project.name !== 'mobile', 'une seule référence, sur téléphone');

    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page).toHaveScreenshot(`rtl-${name}.png`, {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      // La zone de contrôle anti-robot dépend du service qui la dessine.
      mask: [page.locator('iframe')],
    });
  });
}
