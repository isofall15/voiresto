import { mkdirSync, writeFileSync } from 'node:fs';
import { devices, type Browser, type Page } from '@playwright/test';
import { expect, test } from '../e2e/helpers/fixtures';
import { BUDGETS } from './budgets';
import { createPerfRestaurants, origin, removePerfRestaurants } from './seed';

// Mesure et budgets des pages publiques (prompt 26) : poids transféré à froid, nombre de requêtes, taille de la réponse de
// recherche, puis affichage et réactivité sur un réseau ralenti avec un processeur quatre fois plus lent. Vrai serveur de
// production, vraie base. Les budgets (budgets.ts) font échouer le test ; les mesures sont écrites dans
// test-results/perf/report.json (docs/performance.md).

const runId = Date.now().toString(36);
const mainSlug = `perf-page-${runId}`;

const PAGES = [
  ['accueil', '/fr'],
  ['recherche', '/fr/search'],
  ['fiche', `/fr/restaurants/${mainSlug}`],
  ['menus', `/fr/restaurants/${mainSlug}/menus`],
  ['connexion', '/fr/login'],
  ['inscription', '/fr/signup'],
] as const;

type Weight = { requests: number; ko: Record<string, number>; withoutImagesKo: number; prefetched: string[]; urls: string[] };
type Timing = { fcpMs: number; lcpMs: number; cls: number; blockedMs: number; loadMs: number; inpMs: number };

/** Réseaux simulés. « slow 4G » est celui de Lighthouse mobile (budgets) ; « 3G lente » est relevée pour information. */
const NETWORKS = {
  slow4g: { latency: 150, downloadKbps: 1_600, uploadKbps: 750 },
  slow3g: { latency: 400, downloadKbps: 400, uploadKbps: 400 },
} as const;

/** Un geste réel sur la page, pour mesurer le délai avant que l'écran réponde (INP). */
const GESTURES: Partial<Record<string, (page: Page) => Promise<void>>> = {
  accueil: (page) => page.locator('summary').first().click(),
  recherche: (page) => page.getByRole('button', { name: 'Autour de moi' }).click(),
  connexion: (page) => page.getByRole('button', { name: 'Afficher le mot de passe' }).click(),
};

const toKo = (bytes: number) => Math.round(bytes / 102.4) / 10;
const phone = { ...devices['Pixel 7'], serviceWorkers: 'block', reducedMotion: 'reduce' } as const;

/** Visite À FROID (aucun cache) : octets transférés, compressés, par type de ressource. */
async function weigh(browser: Browser, url: string, withResults = false): Promise<Weight> {
  const context = await browser.newContext(
    withResults ? { ...phone, permissions: ['geolocation'], geolocation: origin } : phone,
  );
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Network.enable');
  const types = new Map<string, string>();
  const paths = new Map<string, string>();
  const bytes: Record<string, number> = {};
  const urls: string[] = [];
  // Pages demandées en arrière-plan (préchargement de liens) : il n'en faut aucune à l'arrivée sur une page.
  const prefetched: string[] = [];
  client.on('Network.responseReceived', (event) => {
    const path = new URL(event.response.url).pathname;
    types.set(event.requestId, event.type);
    paths.set(event.requestId, path);
    if (event.type === 'Fetch' && /^\/(fr|en|es|pt|ar)(\/|$)/.test(path)) prefetched.push(path);
  });
  client.on('Network.loadingFinished', (event) => {
    const type = types.get(event.requestId) ?? 'Autre';
    bytes[type] = (bytes[type] ?? 0) + event.encodedDataLength;
    urls.push(`${type} ${toKo(event.encodedDataLength)} ${paths.get(event.requestId) ?? '?'}`);
  });
  await page.goto(url, { waitUntil: 'networkidle' });
  if (withResults) {
    // La recherche autour de soi, jusqu'aux dix résultats : ce que coûte réellement une recherche.
    await page.getByRole('button', { name: 'Autour de moi' }).click();
    const cards = page.getByRole('article');
    await expect(cards).toHaveCount(10);
    // La personne parcourt toute la liste : les vignettes différées et les éventuels préchargements se déclenchent.
    for (let n = 0; n < 10; n++) {
      await cards.nth(n).scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(3_000);
  }
  await context.close();
  const total = Object.entries(bytes)
    .filter(([type]) => type !== 'Image')
    .reduce((sum, [, size]) => sum + size, 0);
  return {
    requests: urls.length,
    ko: Object.fromEntries(Object.entries(bytes).map(([type, size]) => [type, toKo(size)])),
    withoutImagesKo: toKo(total),
    prefetched,
    urls,
  };
}

/** Affichage, puis réponse à un geste, sur un réseau ralenti avec un processeur quatre fois plus lent. */
async function time(
  browser: Browser,
  url: string,
  network: (typeof NETWORKS)[keyof typeof NETWORKS],
  gesture?: (page: Page) => Promise<void>,
): Promise<Timing> {
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  await page.addInitScript(() => {
    const perf = { lcp: 0, cls: 0, blocked: 0, inp: 0 };
    (window as unknown as { perf: typeof perf }).perf = perf;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) perf.lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) perf.cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) perf.blocked += Math.max(0, entry.duration - 50);
    }).observe({ type: 'longtask', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { interactionId?: number })[]) {
        if (entry.interactionId) perf.inp = Math.max(perf.inp, entry.duration);
      }
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  });
  const client = await context.newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: network.latency,
    downloadThroughput: (network.downloadKbps * 1000) / 8,
    uploadThroughput: (network.uploadKbps * 1000) / 8,
  });
  await client.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 });
  await page.waitForTimeout(3_000);
  if (gesture) {
    await gesture(page);
    await page.waitForTimeout(1_000);
  }
  const result = await page.evaluate(() => {
    const perf = (window as unknown as { perf: { lcp: number; cls: number; blocked: number; inp: number } }).perf;
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const paint = performance.getEntriesByName('first-contentful-paint')[0];
    return {
      fcpMs: paint?.startTime ?? 0,
      lcpMs: perf.lcp,
      cls: perf.cls,
      blockedMs: perf.blocked,
      loadMs: navigation.loadEventEnd,
      inpMs: perf.inp,
    };
  });
  await context.close();
  return {
    fcpMs: Math.round(result.fcpMs),
    lcpMs: Math.round(result.lcpMs),
    cls: Math.round(result.cls * 1000) / 1000,
    blockedMs: Math.round(result.blockedMs),
    loadMs: Math.round(result.loadMs),
    inpMs: Math.round(result.inpMs),
  };
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  await createPerfRestaurants(mainSlug, runId);
});

test.afterAll(async () => {
  await removePerfRestaurants();
});

/** Budgets de poids d'une visite à froid : chaque dépassement est signalé, tous sont relevés avant l'échec. */
function checkWeight(label: string, weight: Weight) {
  expect.soft(weight.prefetched, `${label} : pages téléchargées à l’avance`).toEqual([]);
  expect.soft(weight.ko.Script ?? 0, `${label} : JavaScript (Ko)`).toBeLessThanOrEqual(BUDGETS.scriptKo);
  expect.soft(weight.ko.Stylesheet ?? 0, `${label} : styles (Ko)`).toBeLessThanOrEqual(BUDGETS.styleKo);
  expect.soft(weight.ko.Document ?? 0, `${label} : HTML (Ko)`).toBeLessThanOrEqual(BUDGETS.documentKo);
  expect.soft(weight.withoutImagesKo, `${label} : poids sans les images (Ko)`).toBeLessThanOrEqual(BUDGETS.withoutImagesKo);
  expect.soft(weight.ko.Image ?? 0, `${label} : images (Ko)`).toBeLessThanOrEqual(BUDGETS.imagesKo);
}

test('budgets des pages publiques et de la recherche', async ({ browser, request }) => {
  test.setTimeout(900_000);
  const report: Record<string, unknown> = {};
  for (const [label, url] of PAGES) {
    await request.get(url); // première visite : génération éventuelle de la page
    const weight = await weigh(browser, url);
    const slow4g = await time(browser, url, NETWORKS.slow4g, GESTURES[label]);
    const slow3g = await time(browser, url, NETWORKS.slow3g);
    report[label] = { ...weight, slow4g, slow3g };
    console.info(
      `[PERF] ${label} ${JSON.stringify({ requests: weight.requests, ko: weight.ko, horsImagesKo: weight.withoutImagesKo, slow4g, slow3g })}`,
    );
    checkWeight(label, weight);
    expect.soft(weight.requests, `${label} : téléchargements`).toBeLessThanOrEqual(BUDGETS.requests);
    expect.soft(slow4g.lcpMs, `${label} : affichage principal (LCP, ms)`).toBeLessThanOrEqual(BUDGETS.lcpMs);
    expect.soft(slow4g.cls, `${label} : décalages de mise en page (CLS)`).toBeLessThanOrEqual(BUDGETS.cls);
    expect.soft(slow4g.inpMs, `${label} : réponse à un geste (INP, ms)`).toBeLessThanOrEqual(BUDGETS.inpMs);
  }

  // Une recherche complète, résultats parcourus jusqu'en bas : même exigences de poids, aucune fiche téléchargée à l'avance.
  const results = await weigh(browser, '/fr/search', true);
  report.resultats = results;
  console.info(`[PERF] résultats ${JSON.stringify({ requests: results.requests, ko: results.ko })}`);
  checkWeight('résultats de recherche', results);

  const search = await request.get(`/api/search?lat=${origin.latitude}&lng=${origin.longitude}`);
  expect(search.status()).toBe(200);
  const body = await search.body();
  expect(((await search.json()) as { results: unknown[] }).results).toHaveLength(10);
  expect.soft(body.length, 'réponse de recherche (octets)').toBeLessThanOrEqual(BUDGETS.searchJsonBytes);
  report.search = { jsonBytes: body.length };
  console.info(`[PERF] recherche ${JSON.stringify(report.search)}`);

  mkdirSync('test-results/perf', { recursive: true });
  writeFileSync('test-results/perf/report.json', JSON.stringify(report, null, 2));
});
