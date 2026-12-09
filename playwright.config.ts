import { defineConfig, devices } from '@playwright/test';
import { E2E_CRON_SECRET, localSmtpPort } from './tests/e2e/helpers/cron-secret';
import { MOCK_WEBHOOK_SECRET as PAYMENT_SECRET } from './tests/e2e/helpers/payment-secret';

// Tests de parcours (Playwright). Deux serveurs sont lancés :
//  - production (port 3100) : l'application doit avoir été construite (npm run build) ;
//  - développement (port 3101) : réservé à la page de démonstration du design system, qui n'existe
//    pas en production (tests/e2e/design-system-dev.spec.ts, projet « dev »).
// Un seul serveur de développement peut tourner par dossier : arrêter « npm run dev » avant
// de lancer ces tests, ou le laisser (reuseExistingServer) s'il écoute déjà sur le port 3101.
const productionPort = 3100;
const developmentPort = 3101;
const turnstilePort = 3199;
const developmentSpec = /design-system-dev\.spec\.ts$/;
// Tests qui changent un réglage commun à tout le site (langue, pays, tarif, publicité) : ils tournent SEULS, après les autres.
const exclusiveSpec = /\.exclusive\.spec\.ts$/;
// La recherche « autour de moi » n'a pas de rayon et son parcours compte les restaurants qu'il a créés : il tourne EN PREMIER
// et SEUL, sur téléphone puis sur ordinateur, avant les parcours qui publient des restaurants visibles
// (tests/security/e2e-search-isolation.test.ts).
const searchSpec = /[\\/]search\.spec\.ts$/;
// Trois profils d'appareil et cinq langues (prompt 27) : le parcours fixe lui-même ses écrans, il n'est joué qu'une fois.
const profilesSpec = /[\\/]profiles\.spec\.ts$/;
// Parcours du référencement : il publie des restaurants visibles, après les groupes mobile et ordinateur.
const seoSpec = /[\\/]seo\.spec\.ts$/;
// Application installable (prompt 25) : seuls parcours qui autorisent le service worker. Ils publient un restaurant et
// réécrivent public/sw.js (essai de mise à jour) : ils tournent en tout dernier.
const pwaSpec = /[\\/]pwa\.spec\.ts$/;

export default defineConfig({
  testDir: './tests/e2e',
  // Après les derniers parcours, le journal entier du serveur est relu : aucune donnée personnelle ni secret (prompt 28).
  globalTeardown: './tests/e2e/helpers/server-log-teardown.ts',
  fullyParallel: true,
  // Deux navigateurs en parallèle au plus. Avec davantage (moitié des cœurs par défaut), un poste de 8 Go qui
  // fait aussi tourner Docker sature : des tests aléatoires dépassent alors leur délai de 30 s (constaté le
  // 19/11/2026 : 1 à 2 échecs différents à chaque exécution, aucun avec 2 processus).
  workers: 2,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // La seconde tentative sert à garder une trace de diagnostic, jamais à faire passer un test instable (prompt 27) : un
  // parcours réussi seulement à la reprise fait échouer l'exécution.
  failOnFlakyTests: Boolean(process.env.CI),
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
    // Service workers bloqués : une page servie depuis le cache de l'appareil fausserait les parcours (publication,
    // suspension, expiration), et les requêtes interceptées (page.route) ne les traverseraient plus. Le projet « pwa » les
    // autorise.
    serviceWorkers: 'block',
  },
  // Mobile d'abord (CLAUDE.md, section 7), puis ordinateur.
  projects: [
    // Pour ne lancer qu'un des groupes suivants sans la recherche : --no-deps.
    { name: 'search-mobile', testMatch: searchSpec, use: { ...devices['Pixel 7'] } },
    { name: 'search-desktop', testMatch: searchSpec, use: { ...devices['Desktop Chrome'] }, dependencies: ['search-mobile'] },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
      testIgnore: [developmentSpec, searchSpec, profilesSpec, exclusiveSpec, seoSpec, pwaSpec],
      dependencies: ['search-desktop'],
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: [developmentSpec, searchSpec, profilesSpec, exclusiveSpec, seoSpec, pwaSpec],
      dependencies: ['search-desktop'],
    },
    { name: 'profiles', testMatch: profilesSpec, use: { ...devices['Desktop Chrome'] }, dependencies: ['search-desktop'] },
    {
      // Après les parcours de recherche (voir seoSpec). Pour ne lancer que ce groupe : --project=seo-mobile --no-deps.
      name: 'seo-mobile',
      testMatch: seoSpec,
      use: { ...devices['Pixel 7'] },
      dependencies: ['search-mobile', 'search-desktop', 'mobile', 'desktop', 'profiles', 'dev'],
    },
    {
      name: 'seo-desktop',
      testMatch: seoSpec,
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['search-mobile', 'search-desktop', 'mobile', 'desktop', 'profiles', 'dev'],
    },
    {
      // Après tous les autres (dépendances). Pour ne lancer que ce projet : --project=exclusive --no-deps.
      name: 'exclusive',
      testMatch: exclusiveSpec,
      use: { ...devices['Pixel 7'] },
      dependencies: ['mobile', 'desktop', 'profiles', 'dev', 'seo-mobile', 'seo-desktop'],
    },
    {
      // En tout dernier (voir pwaSpec). Pour ne lancer que ce projet : --project=pwa --no-deps.
      name: 'pwa',
      testMatch: pwaSpec,
      use: { ...devices['Pixel 7'] },
      dependencies: ['exclusive'],
    },
    {
      // En-têtes de cache (prompt 26). Pour ne lancer que ce projet : --project=cache --no-deps.
      name: 'cache',
      testDir: './tests/performance',
      testMatch: /cache\.spec\.ts$/,
      use: { ...devices['Pixel 7'] },
      dependencies: ['pwa'],
    },
    {
      // Mesures et budgets de performance (prompt 26) : après tout le reste et SEULS, pour ne rien fausser (le groupe publie des
      // restaurants) et pour mesurer une application au repos. Pour ne lancer que ce projet : --project=perf --no-deps.
      name: 'perf',
      testDir: './tests/performance',
      testMatch: /pages\.spec\.ts$/,
      use: { ...devices['Pixel 7'] },
      dependencies: ['cache'],
    },
    {
      // Lighthouse CI (prompt 26) : après les budgets, SEUL pour la même raison. Pour ne lancer que ce projet :
      // --project=lighthouse --no-deps.
      name: 'lighthouse',
      testDir: './tests/performance',
      testMatch: /lighthouse\.spec\.ts$/,
      use: { ...devices['Pixel 7'] },
      dependencies: ['perf'],
    },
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
      env: {
        E2E_TRUST_IP_HEADER: '1',
        // Récupération du mot de passe (prompt 12) : délai minimal de 2 secondes entre deux demandes (60 par défaut) pour que
        // le test des six demandes n'attende pas des minutes ; clés de test PUBLIÉES par Cloudflare (aucun secret) et faux
        // service de validation local à la place de Cloudflare (tests/e2e/helpers/mock-turnstile.mjs ; sans effet hors local).
        PASSWORD_RESET_MIN_INTERVAL_SECONDS: '2',
        TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
        TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
        E2E_TURNSTILE_VERIFY_URL: `http://127.0.0.1:${turnstilePort}/siteverify`,
        // Paiements (prompt 18) : le prestataire SIMULÉ est activé pour les parcours (refusé si APP_ENV=production). Le secret est une
        // valeur d'essai que les tests connaissent pour signer leurs événements (tests/e2e/helpers/payment-secret.ts).
        PAYMENT_PROVIDERS: 'mock',
        PAYMENT_MOCK_WEBHOOK_SECRET: PAYMENT_SECRET,
        // Tâche planifiée (prompt 19) : secret d'essai connu des tests (tests/e2e/helpers/cron-secret.ts), qui appellent la vraie route
        // comme Vercel Cron. Les e-mails de notification partent par SMTP vers le courrier de test local (Mailpit, port SMTP de
        // supabase/config.toml) : lisibles par son API web, jamais envoyés à l'extérieur.
        CRON_SECRET: E2E_CRON_SECRET,
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(localSmtpPort()),
        SMTP_FROM: 'notifications@nearesto.test',
      },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // Faux service de validation Turnstile (voir ci-dessus).
      command: `node tests/e2e/helpers/mock-turnstile.mjs ${turnstilePort}`,
      url: `http://127.0.0.1:${turnstilePort}/calls`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `npm run dev -- --port ${developmentPort}`,
      url: `http://localhost:${developmentPort}/fr`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
