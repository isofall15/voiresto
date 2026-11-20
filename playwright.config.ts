import { defineConfig, devices } from '@playwright/test';

// Tests de parcours (Playwright). Deux serveurs sont lancés :
//  - production (port 3100) : l'application doit avoir été construite (npm run build) ;
//  - développement (port 3101) : réservé à la page de démonstration du design system, qui n'existe
//    pas en production (tests/e2e/design-system-dev.spec.ts, projet « dev »).
// Un seul serveur de développement peut tourner par dossier : arrêter « npm run dev » avant
// de lancer ces tests, ou le laisser (reuseExistingServer) s'il écoute déjà sur le port 3101.
const productionPort = 3100;
const developmentPort = 3101;
const developmentSpec = /design-system-dev\.spec\.ts$/;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  // Deux navigateurs en parallèle au plus. Avec davantage (moitié des cœurs par défaut), un poste de 8 Go qui
  // fait aussi tourner Docker sature : des tests aléatoires dépassent alors leur délai de 30 s (constaté le
  // 19/11/2026 : 1 à 2 échecs différents à chaque exécution, aucun avec 2 processus).
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${productionPort}`,
    // Trace seulement à la nouvelle tentative (intégration continue). Enregistrer une trace pendant TOUS les tests sature un
    // poste de 8 Go : captures d'écran en continu et un fichier par image (le navigateur, le processus de test et
    // l'observateur de fichiers de l'éditeur dépassent chacun un cœur), si bien que la pile locale (Docker) manque de
    // processeur, que le service d'authentification dépasse son délai de 10 secondes et que les tests échouent au hasard
    // (constaté le 20/11/2026). Pour diagnostiquer un échec : npx playwright test --trace=retain-on-failure.
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // Animations coupées : l'interface respecte prefers-reduced-motion (indicateur de chargement immobile). Un indicateur
    // animé fait produire des images en continu au navigateur sans interface (rendu logiciel) pendant chaque attente.
    reducedMotion: 'reduce',
  },
  // Mobile d'abord (CLAUDE.md, section 7), puis ordinateur.
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testIgnore: developmentSpec },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: developmentSpec },
    {
      // Le serveur de développement compile chaque page à la première visite : délais élargis.
      name: 'dev',
      testMatch: developmentSpec,
      timeout: 120_000,
      use: { ...devices['Pixel 7'], baseURL: `http://localhost:${developmentPort}` },
    },
  ],
  webServer: [
    {
      // « next start » via scripts/e2e-server.mjs, qui recopie sa sortie dans un fichier de journal relu par le test
      // des journaux (tests/e2e/auth-logs.spec.ts). E2E_TRUST_IP_HEADER : le serveur de test lit « x-vercel-forwarded-for »
      // (adresse IP propre à chaque test, sans quoi les tests épuiseraient les limites par adresse IP) ; sans effet hors
      // de l'environnement local (src/lib/security/client-ip.ts). Un serveur déjà lancé sans cette variable est réutilisé
      // tel quel : les tests d'authentification y seraient alors freinés par les limites par adresse IP.
      command: `node scripts/e2e-server.mjs ${productionPort}`,
      url: `http://localhost:${productionPort}`,
      env: { E2E_TRUST_IP_HEADER: '1' },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --port ${developmentPort}`,
      url: `http://localhost:${developmentPort}/fr`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
