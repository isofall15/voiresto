import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { expect, test } from '../e2e/helpers/fixtures';
import { createPerfRestaurants, removePerfRestaurants } from './seed';

// Lighthouse CI sur les pages clés (prompt 26) : même site construit et même base locale que les budgets. Les seuils sont dans
// lighthouserc.js. Résumé écrit dans test-results/lighthouse/summary.json ; rapports complets dans le sous-dossier .lighthouseci.

const runId = Date.now().toString(36);
const mainSlug = `perf-light-${runId}`;
const PATHS = ['/fr', '/fr/search', `/fr/restaurants/${mainSlug}`, '/fr/login', '/fr/signup'];

const workDirectory = resolve('test-results', 'lighthouse');
const cli = resolve('node_modules', '@lhci', 'cli', 'src', 'cli.js');
const config = resolve('tests', 'performance', 'lighthouserc.js');
/** Port local sur lequel Lighthouse rejoint le navigateur de test (réglage « port » de lighthouserc.js). */
const debugPort = (createRequire(__filename)(config) as { ci: { collect: { settings: { port: number } } } }).ci.collect
  .settings.port;

function lhci(args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [cli, ...args, `--config=${config}`], { cwd: workDirectory });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', fail);
    child.on('close', (code) => done({ code: code ?? 1, output }));
  });
}

type Report = {
  requestedUrl: string;
  categories: Record<string, { score: number }>;
  audits: Record<string, { numericValue?: number; score: number | null }>;
};

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Une ligne par page : la valeur médiane des passages. */
function summarize() {
  const directory = join(workDirectory, '.lighthouseci');
  const reports = readdirSync(directory)
    .filter((name) => /^lhr-.*\.json$/.test(name))
    .map((name) => JSON.parse(readFileSync(join(directory, name), 'utf8')) as Report);
  const pages = new Map<string, Report[]>();
  for (const report of reports) {
    const path = new URL(report.requestedUrl).pathname.replace(mainSlug, ':slug');
    pages.set(path, [...(pages.get(path) ?? []), report]);
  }
  return [...pages].map(([path, runs]) => {
    const score = (name: string) => Math.round(median(runs.map((run) => run.categories[name]?.score ?? 0)) * 100);
    const value = (name: string) => median(runs.map((run) => run.audits[name]?.numericValue ?? 0));
    return {
      path,
      runs: runs.length,
      performance: score('performance'),
      accessibility: score('accessibility'),
      bestPractices: score('best-practices'),
      seo: score('seo'),
      fcpMs: Math.round(value('first-contentful-paint')),
      lcpMs: Math.round(value('largest-contentful-paint')),
      tbtMs: Math.round(value('total-blocking-time')),
      cls: Math.round(value('cumulative-layout-shift') * 1000) / 1000,
    };
  });
}

test.beforeAll(async () => {
  await createPerfRestaurants(mainSlug, runId);
});

test.afterAll(async () => {
  await removePerfRestaurants();
});

test('Lighthouse : seuils des pages clés', async ({ baseURL, request }) => {
  test.setTimeout(1_200_000);
  mkdirSync(workDirectory, { recursive: true });
  const urls = PATHS.map((path) => new URL(path, baseURL).href);
  // Première visite : génération éventuelle des pages, hors mesure.
  for (const url of urls) expect((await request.get(url)).status(), url).toBe(200);

  // Un navigateur de test (le même que les parcours), que Lighthouse rejoint par son port local.
  const browser = await chromium.launch({ args: [`--remote-debugging-port=${debugPort}`] });
  const collected = await lhci(['collect', ...urls.map((url) => `--url=${url}`)]).finally(() => browser.close());
  expect(collected.code, collected.output).toBe(0);

  const summary = summarize();
  for (const line of summary) console.info(`[LIGHTHOUSE] ${JSON.stringify(line)}`);
  writeFileSync(join(workDirectory, 'summary.json'), JSON.stringify(summary, null, 2));
  expect(summary.map((line) => line.runs)).toEqual(PATHS.map(() => 3));

  // Sur « 3G lente », le relevé est informatif : aucun seuil.
  if (process.env.LIGHTHOUSE_NETWORK === '3g') return;
  const asserted = await lhci(['assert']);
  expect(asserted.code, asserted.output).toBe(0);
});
