import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import base from '../../playwright.config';

// Essais de charge (prompt 27) : sur demande seulement (« npm run test:load »), jamais dans la suite ordinaire, car des
// seuils de temps sur une machine partagée échoueraient au hasard. Même serveur de production local que les parcours
// (« npm run build » d'abord) ; la cible est toujours ce poste.

const servers = [base.webServer].flat().filter((server) => server !== undefined) as NonNullable<
  Exclude<PlaywrightTestConfig['webServer'], unknown[]>
>[];
const production = servers.filter((server) => server.command.includes('e2e-server.mjs'));

export default defineConfig({
  testDir: '.',
  testMatch: /load\.spec\.ts$/,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  reporter: 'list',
  use: { ...base.use },
  projects: [{ name: 'load', use: { ...devices['Desktop Chrome'] } }],
  // Les commandes du serveur sont relatives à la racine du dépôt.
  webServer: production.map((server) => ({ ...server, cwd: '../..' })),
});
