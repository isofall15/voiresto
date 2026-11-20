import { expect, test, type Page } from '@playwright/test';

// Critère d'acceptation de la phase 9 : « la CSP ne provoque aucune erreur dans la console du navigateur sur les pages
// existantes ». Chaque page est ouverte dans un vrai navigateur (mobile puis ordinateur, serveur de production) ; on relève
// les erreurs de la console, les exceptions de la page ET les événements « securitypolicyviolation » du navigateur.
declare global {
  interface Window {
    __violations?: string[];
    __next_f?: unknown[];
  }
}

async function watch(page: Page) {
  const problems: string[] = [];
  page.on('console', (message) => {
    // Chromium journalise comme erreur le « 404 » de la page elle-même (page introuvable) : ce n'est pas une violation.
    const isOwn404 = message.location().url === page.url() && /status of 404/.test(message.text());
    if (message.type() === 'error' && !isOwn404) problems.push(`console : ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`exception : ${error.message}`));
  page.on('requestfailed', (request) => {
    // Une requête annulée par le navigateur lui-même (navigation) n'est pas une violation.
    if (request.failure()?.errorText !== 'net::ERR_ABORTED')
      problems.push(`requête échouée : ${request.url()}`);
  });
  await page.addInitScript(() => {
    window.__violations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__violations?.push(`${event.violatedDirective} ← ${event.blockedURI || 'inline'}`);
    });
  });
  return problems;
}

const pages = [
  '/fr',
  '/en',
  '/es',
  '/pt',
  '/ar',
  '/fr/search',
  '/ar/search',
  // Pages d'inscription et de vérification (phase 10) : formulaires clients, cookie lu côté serveur.
  '/fr/signup',
  '/ar/signup',
  '/fr/verify-email',
  '/en/verify-email',
  '/fr/page-inexistante',
  '/en/page-inexistante',
];

for (const path of pages) {
  test(`${path} : aucune erreur de console ni violation de la CSP`, async ({ page }) => {
    const problems = await watch(page);

    const response = await page.goto(path);
    await page.waitForLoadState('networkidle');

    expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
    expect(await page.evaluate(() => window.__violations)).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test('les scripts en ligne de Next.js s’exécutent malgré la CSP : la page s’hydrate', async ({
  page,
}) => {
  const problems = await watch(page);

  await page.goto('/fr');
  await page.waitForLoadState('networkidle');

  // « self.__next_f » est alimenté par les scripts en ligne du rendu serveur : s'ils étaient bloqués, il n'existerait pas.
  expect(await page.evaluate(() => Array.isArray(window.__next_f))).toBe(true);
  expect(await page.evaluate(() => window.__violations)).toEqual([]);
  expect(problems).toEqual([]);
});

test('une injection de script en ligne par l’adresse n’est pas exécutée (rien dans le DOM ne passe par la page)', async ({
  page,
}) => {
  const problems = await watch(page);
  let executed = false;
  await page.exposeFunction('markExecuted', () => {
    executed = true;
  });

  await page.goto('/fr/search?q=%3Cscript%3EmarkExecuted()%3C%2Fscript%3E');
  await page.waitForLoadState('networkidle');

  expect(executed).toBe(false);
  expect(problems.filter((problem) => problem.startsWith('exception'))).toEqual([]);
});
