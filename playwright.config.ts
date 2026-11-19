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
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${productionPort}`,
    trace: 'on-first-retry',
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
      command: `npm run start -- --port ${productionPort}`,
      url: `http://localhost:${productionPort}`,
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
