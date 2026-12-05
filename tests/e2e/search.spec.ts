import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './helpers/fixtures';
import { adminClient } from './helpers/local-stack';

// Recherche géographique (prompt 16), de bout en bout : vrai navigateur, vrai serveur de production, vraie base. La géolocalisation
// est SIMULÉE (Playwright) : accordée, refusée, indisponible, absente. Les restaurants d'essai sont créés avec la clé secrète autour
// d'un point isolé de l'océan Indien (propre à chaque appareil) et supprimés à la fin. Ce parcours est joué seul, avant les autres.
//
// Les douze restaurants sont nommés « Resto 12 », « Resto 11 »... du PLUS PROCHE au plus loin : l'ordre par distance est donc
// l'inverse de l'ordre alphabétique, ce qui permet de savoir à coup sûr quel classement la page a appliqué.

const admin = adminClient();
const runId = Date.now().toString(36);

type Origin = { latitude: number; longitude: number; marker: string };
const ORIGINS: Record<string, Origin> = {
  mobile: { latitude: -33.0, longitude: 80.0, marker: 'mobile' },
  desktop: { latitude: -36.0, longitude: 84.0, marker: 'desktop' },
};

let origin: Origin;
let seeded: string[] = [];

/** Nom du restaurant le plus proche : « Resto 12 <repère> », puis 11... jusqu'au plus loin « Resto 01 <repère> ». */
const nameOf = (rank: number, marker: string) => `Resto ${String(13 - rank).padStart(2, '0')} ${marker}`;

async function seed(project: string) {
  const config = ORIGINS[project] ?? ORIGINS.mobile!;
  origin = config;
  const country = await admin.from('countries').select('id').eq('iso2', 'SN').single();
  expect(country.error).toBeNull();
  const chain = await admin.from('administrative_regions').select('id, code').in('code', ['SN01', 'SN0101', 'SN010101']);
  expect(chain.error).toBeNull();
  const idOf = (code: string) => (chain.data ?? []).find((row) => row.code === code)?.id as string;

  const owner = await admin.auth.admin.createUser({
    email: `e2e-recherche-${config.marker}-${runId}@exemple.test`,
    password: `Essai-${runId}-Aa1!`,
    email_confirm: true,
    user_metadata: { full_name: 'Essai Recherche' },
  });
  expect(owner.error).toBeNull();
  const ownerId = owner.data.user?.id as string;
  seeded = [ownerId];

  for (let rank = 1; rank <= 12; rank++) {
    const inserted = await admin
      .from('restaurants')
      .insert({
        owner_id: ownerId,
        slug: `e2e-recherche-${config.marker}-${runId}-${rank}`,
        name: nameOf(rank, config.marker),
        country_id: country.data?.id,
        region_id: idOf('SN01'),
        department_id: idOf('SN0101'),
        arrondissement_id: idOf('SN010101'),
        neighborhood: 'Plateau',
        phone_country_code: '221',
        phone_number: `77${String(2000000 + rank)}`,
        latitude: config.latitude + rank * 0.001,
        longitude: config.longitude,
      })
      .select('id')
      .single();
    expect(inserted.error, `création du restaurant ${rank}`).toBeNull();
    const id = inserted.data?.id as string;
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
}

async function cleanup() {
  const ownerId = seeded[0];
  if (!ownerId) return;
  const ids = (await admin.from('restaurants').select('id').eq('owner_id', ownerId)).data?.map((row) => row.id as string) ?? [];
  if (ids.length > 0) {
    await admin.from('subscriptions').delete().in('restaurant_id', ids);
    await admin.from('restaurants').delete().in('id', ids);
  }
  await admin.auth.admin.deleteUser(ownerId);
  seeded = [];
}

// Tous les tests d'un projet dans un seul processus, dans l'ordre : les données d'essai sont créées une fois et supprimées une fois.
test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({}, testInfo) => {
  // Groupes « search-mobile » et « search-desktop » (playwright.config.ts) : un point d'essai par appareil.
  await seed(testInfo.project.name.replace('search-', ''));
});
test.afterAll(async () => {
  await cleanup();
});

const names = (page: Page) => page.getByRole('heading', { level: 3 }).allTextContents();
const articles = (page: Page) => page.getByRole('article');

/** Ouvre la page de recherche et attend qu'elle soit hydratée (le bouton de position répond). */
async function openSearch(page: Page) {
  await page.goto('/fr/search');
  await expect(page.getByRole('button', { name: 'Autour de moi' })).toBeEnabled();
  // La liste des pays de la recherche manuelle est chargée par le navigateur.
  await expect(page.getByLabel('Pays', { exact: true })).toBeEnabled();
}

async function grantPosition(context: BrowserContext, latitude: number, longitude: number) {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude, longitude });
}

/** Simule un refus (code 1), une indisponibilité (code 2) ou un délai dépassé (code 3) de la géolocalisation du navigateur. */
async function simulateGeolocationError(page: Page, code: 1 | 2 | 3) {
  await page.addInitScript((errorCode) => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_success: unknown, failure: (error: { code: number }) => void) => {
          setTimeout(() => failure({ code: errorCode }), 0);
        },
      },
    });
  }, code);
}

async function removeGeolocation(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
  });
}

test.describe('géolocalisation ACCORDÉE : les plus proches d\'abord, puis « Voir plus »', () => {
  test('aucune demande avant le clic ; après : dix résultats du plus proche au plus loin, distances, puis « Voir plus »', async ({ page, context }) => {
    await grantPosition(context, origin.latitude + 0.0004, origin.longitude + 0.0003);
    // Compte les demandes de position faites par la page : aucune avant le geste du visiteur.
    await page.addInitScript(() => {
      const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      (window as unknown as { __geoCalls: number }).__geoCalls = 0;
      navigator.geolocation.getCurrentPosition = (...args) => {
        (window as unknown as { __geoCalls: number }).__geoCalls += 1;
        return original(...args);
      };
    });
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/search')) requests.push(request.url());
    });

    await openSearch(page);
    expect(await page.evaluate(() => (window as unknown as { __geoCalls: number }).__geoCalls)).toBe(0);
    expect(requests).toEqual([]);

    await page.getByRole('button', { name: 'Autour de moi' }).click();

    await expect(articles(page)).toHaveCount(10);
    expect(await names(page)).toEqual(
      Array.from({ length: 10 }, (_, index) => nameOf(index + 1, origin.marker)),
    );
    // Les distances sont affichées (mètres sous un kilomètre).
    await expect(articles(page).first().getByText(/\d+\s?m\b/)).toBeVisible();

    // « Voir plus » charge les dix suivants à la suite : les deux derniers.
    await page.getByRole('button', { name: 'Voir plus' }).click();
    await expect(articles(page)).toHaveCount(12);
    expect((await names(page)).slice(10)).toEqual([nameOf(11, origin.marker), nameOf(12, origin.marker)]);
    await expect(page.getByRole('button', { name: 'Voir plus' })).toHaveCount(0);

    // Aucune coordonnée précise n'a quitté le navigateur : trois décimales seulement dans chaque adresse.
    const precise = `${(origin.latitude + 0.0004).toFixed(4)}`;
    expect(requests.length).toBeGreaterThanOrEqual(2);
    for (const url of requests) {
      expect(url).not.toContain(precise);
      expect(url).toMatch(/lat=-?\d+(\.\d{1,3})?&lng=-?\d+(\.\d{1,3})?/);
    }
    expect(await page.evaluate(() => (window as unknown as { __geoCalls: number }).__geoCalls)).toBe(1);
  });

  test('la dernière position est mémorisée avec sa date : la visite suivante affiche les résultats sans nouvelle demande', async ({ page, context }) => {
    await grantPosition(context, origin.latitude, origin.longitude);
    await openSearch(page);
    await page.getByRole('button', { name: 'Autour de moi' }).click();
    await expect(articles(page)).toHaveCount(10);

    const stored = await page.evaluate(() => window.localStorage.getItem('nearesto:last-position'));
    expect(JSON.parse(stored ?? '{}')).toMatchObject({ latitude: origin.latitude, longitude: origin.longitude });
    expect(JSON.parse(stored ?? '{}').savedAt).toBeGreaterThan(Date.now() - 60_000);

    // Seconde visite (même navigateur) : le compteur de demandes reste à zéro et les résultats apparaissent seuls.
    await page.addInitScript(() => {
      const original = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      (window as unknown as { __geoCalls: number }).__geoCalls = 0;
      navigator.geolocation.getCurrentPosition = (...args) => {
        (window as unknown as { __geoCalls: number }).__geoCalls += 1;
        return original(...args);
      };
    });
    await page.reload();
    await expect(articles(page)).toHaveCount(10);
    await expect(page.getByText(/Position mémorisée/)).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __geoCalls: number }).__geoCalls)).toBe(0);

    // « Oublier ma position » efface la mémoire et la liste.
    await page.getByRole('button', { name: 'Oublier ma position' }).click();
    await expect(articles(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.localStorage.getItem('nearesto:last-position'))).toBeNull();
  });

  test('chaque carte : photo ou cadre neutre, nom, distance, bouton WhatsApp sûr et « Voir le menu »', async ({ page, context }) => {
    await grantPosition(context, origin.latitude, origin.longitude);
    await openSearch(page);
    await page.getByRole('button', { name: 'Autour de moi' }).click();
    await expect(articles(page)).toHaveCount(10);

    const first = articles(page).first();
    const whatsapp = first.getByRole('link', { name: /WhatsApp/ });
    await expect(whatsapp).toHaveAttribute('href', /^https:\/\/wa\.me\/22177\d+$/);
    await expect(whatsapp).toHaveAttribute('target', '_blank');
    await expect(whatsapp).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(first.getByRole('link', { name: /Voir le menu/ })).toHaveAttribute('href', new RegExp(`/fr/restaurants/e2e-recherche-${origin.marker}-`));
    // Sans photo, un cadre neutre avec une description pour les lecteurs d'écran.
    await expect(first.getByRole('img', { name: 'Pas de photo' })).toBeVisible();
  });
});

test.describe('géolocalisation REFUSÉE, indisponible, délai dépassé, absente : repli par zone', () => {
  for (const [label, code, message] of [
    ['refusée', 1, 'Vous avez refusé la position.'],
    ['indisponible', 2, 'La position n’est pas disponible pour le moment.'],
    ['délai dépassé', 3, 'La position met trop de temps à répondre.'],
  ] as const) {
    test(`${label} : message clair, repli manuel par pays, résultats classés par nom puis « Voir plus »`, async ({ page }) => {
      await simulateGeolocationError(page, code);
      await openSearch(page);

      await page.getByRole('button', { name: 'Autour de moi' }).click();
      await expect(page.getByText(message)).toBeVisible();
      await expect(articles(page)).toHaveCount(0);

      // Repli : un pays et le repère du projet dans le nom (pour ne voir que les restaurants d'essai de ce projet).
      await page.getByLabel('Pays', { exact: true }).selectOption({ label: 'Sénégal' });
      await page.getByLabel('Nom du restaurant').fill(origin.marker);
      await page.getByRole('button', { name: 'Rechercher' }).click();

      await expect(articles(page)).toHaveCount(10);
      // Classement ALPHABÉTIQUE (sans position) : l'inverse de l'ordre par distance.
      const alphabetical = Array.from({ length: 12 }, (_, index) => `Resto ${String(index + 1).padStart(2, '0')} ${origin.marker}`);
      expect(await names(page)).toEqual(alphabetical.slice(0, 10));
      // Aucune distance affichée sans position précise.
      await expect(articles(page).first().getByText(/\d+\s?m\b/)).toHaveCount(0);

      await page.getByRole('button', { name: 'Voir plus' }).click();
      await expect(articles(page)).toHaveCount(12);
      expect((await names(page)).slice(10)).toEqual(alphabetical.slice(10));
    });
  }

  test('navigateur SANS géolocalisation : message dédié et repli manuel', async ({ page }) => {
    await removeGeolocation(page);
    await openSearch(page);

    await page.getByRole('button', { name: 'Autour de moi' }).click();

    await expect(page.getByText('Cet appareil ne peut pas donner sa position.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Rechercher' })).toBeVisible();
  });

  test('un nom seul (sans pays ni position) est refusé avec un message clair, sans requête de recherche', async ({ page }) => {
    await simulateGeolocationError(page, 1);
    await openSearch(page);
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/search')) requests.push(request.url());
    });

    await page.getByLabel('Nom du restaurant').fill('resto');
    await page.getByRole('button', { name: 'Rechercher' }).click();

    await expect(page.getByText('Choisissez aussi un pays')).toBeVisible();
    expect(requests).toEqual([]);
  });

  test('localisation APPROXIMATIVE par la connexion : demandée après un refus, annoncée comme approximative, aucune distance', async ({ page, context, request, clientIp }) => {
    await simulateGeolocationError(page, 1);
    // En-têtes géographiques de Vercel (lus uniquement parce que le serveur de test local les considère comme fiables).
    const geoHeaders = {
      'x-vercel-forwarded-for': clientIp,
      'x-vercel-ip-latitude': String(origin.latitude),
      'x-vercel-ip-longitude': String(origin.longitude),
      'x-vercel-ip-city': 'Port%20d%C3%A9serte',
      'x-vercel-ip-country': 'SN',
    };
    await context.setExtraHTTPHeaders(geoHeaders);
    await openSearch(page);
    await page.getByRole('button', { name: 'Autour de moi' }).click();
    await expect(page.getByText('Vous avez refusé la position.')).toBeVisible();

    await page.getByRole('button', { name: 'Utiliser ma connexion' }).click();

    await expect(articles(page)).toHaveCount(10);
    await expect(page.getByText(/Port déserte.*approximatif/)).toBeVisible();
    await expect(articles(page).first().getByText(/\d+\s?m\b/)).toHaveCount(0);
    // Réponse jamais mise en cache partagé.
    const response = await request.get('/api/search?origin=ip', { headers: geoHeaders });
    expect(response.headers()['cache-control']).toBe('private, no-store');
  });

  test('localisation approximative sans en-têtes de la plateforme : message « indisponible », repli par zone', async ({ page }) => {
    await simulateGeolocationError(page, 1);
    await openSearch(page);
    await page.getByRole('button', { name: 'Autour de moi' }).click();

    await page.getByRole('button', { name: 'Utiliser ma connexion' }).click();

    await expect(page.getByText('Position approximative indisponible. Cherchez par zone.')).toBeVisible();
  });
});

test.describe('API publique /api/search', () => {
  test('taille de page demandée supérieure à dix : dix résultats au plus, réponse minimale, cache public court', async ({ request }) => {
    const response = await request.get(`/api/search?lat=${origin.latitude}&lng=${origin.longitude}&limit=500`);

    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('public, s-maxage=30, stale-while-revalidate=60');
    expect(response.headers()['set-cookie']).toBeUndefined();
    const body = (await response.json()) as { results: Record<string, unknown>[]; nextCursor: string | null };
    expect(body.results).toHaveLength(10);
    expect(Object.keys(body).sort()).toEqual(['nextCursor', 'results']);
    expect(Object.keys(body.results[0] ?? {}).sort()).toEqual([
      'distanceMeters',
      'id',
      'name',
      'phoneCountryCode',
      'phoneNumber',
      'slug',
      'thumbnailUrl',
    ]);
    expect((await response.text()).length).toBeLessThan(12 * 1024);
  });

  test('paramètres invalides : 422 générique, sans détail', async ({ request }) => {
    for (const query of ['', 'lat=91&lng=10', 'lat=10', 'q=abc', 'lat=1&lng=1&x=2', 'lat=1&lng=1&limit=abc', 'lat=1&lng=1&cursor=n-importe-quoi']) {
      const response = await request.get(`/api/search?${query}`);
      expect(response.status(), query).toBe(422);
      const error = ((await response.json()) as { error: { code: string } }).error;
      expect(error.code).toBe('VALIDATION');
      expect(Object.keys(error).sort()).toEqual(['code', 'errorId', 'fieldErrors']);
    }
  });

  test('énumération : le défilement en profondeur est freiné (429 avec Retry-After) sans bloquer une nouvelle recherche', async ({ request }) => {
    const first = (await (await request.get(`/api/search?lat=${origin.latitude}&lng=${origin.longitude}`)).json()) as { nextCursor: string };
    expect(first.nextCursor).toBeTruthy();

    let blocked = 0;
    for (let i = 0; i < 31; i++) {
      const response = await request.get(`/api/search?lat=${origin.latitude}&lng=${origin.longitude}&cursor=${first.nextCursor}`);
      if (response.status() === 429) {
        blocked += 1;
        expect(Number(response.headers()['retry-after'])).toBeGreaterThan(0);
      }
    }
    expect(blocked).toBeGreaterThanOrEqual(1);
    expect((await request.get(`/api/search?lat=${origin.latitude + 0.5}&lng=${origin.longitude}`)).status()).toBe(200);
  });
});

test.describe('accessibilité de la page de recherche', () => {
  test('aucune violation (axe) au chargement et avec des résultats', async ({ page, context }) => {
    await openSearch(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await grantPosition(context, origin.latitude, origin.longitude);
    await page.getByRole('button', { name: 'Autour de moi' }).click();
    await expect(articles(page)).toHaveCount(10);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});
