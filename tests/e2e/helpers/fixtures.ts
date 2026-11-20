import { randomBytes } from 'node:crypto';
import { expect as baseExpect, test as base } from '@playwright/test';

/**
 * Fixtures des tests de parcours d'authentification.
 *
 * Adresse IP propre à chaque test : le serveur de test (playwright.config.ts) lit « x-vercel-forwarded-for » comme le
 * ferait Vercel (variable E2E_TRUST_IP_HEADER, voir src/lib/security/client-ip.ts). Chaque test a ainsi ses propres
 * compteurs de limitation par adresse IP : les tests ne se bloquent pas entre eux (dix inscriptions par heure et par
 * adresse), et la limitation reste ACTIVE, donc éprouvée par les tests qui l'attendent.
 */
function randomPrivateIp(): string {
  const [a, b, c] = randomBytes(3);
  return `10.${a}.${b}.${((c ?? 0) % 250) + 1}`;
}

export const test = base.extend<{ clientIp: string; slowStack: void; networkDiagnostics: void }>({
  clientIp: async ({}, provide) => {
    await provide(randomPrivateIp());
  },
  // Diagnostic des échecs sans trace (la trace sature le poste, voir playwright.config.ts) : une page qui s'ouvre sans styles
  // ni scripts, ou qui ne s'hydrate jamais, ne laisse sinon qu'une capture d'écran. Les requêtes en échec, les réponses
  // d'erreur et les erreurs de script de la page sont joints au rapport des SEULS tests en échec. Chemins seulement : ni
  // paramètre d'adresse, ni contenu (aucune donnée personnelle).
  networkDiagnostics: [
    async ({ page }, provide, testInfo) => {
      const problems: string[] = [];
      const note = (text: string) => problems.push(`${new Date().toISOString()} ${text}`);
      page.on('requestfailed', (request) => {
        note(
          `ÉCHEC ${request.method()} ${new URL(request.url()).pathname} : ${request.failure()?.errorText ?? 'inconnu'}`,
        );
      });
      page.on('response', (response) => {
        if (response.status() >= 400) {
          note(
            `${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`,
          );
        }
      });
      page.on('pageerror', (error) => note(`ERREUR DE SCRIPT ${error.message.slice(0, 200)}`));
      await provide();
      if (testInfo.status !== testInfo.expectedStatus && problems.length > 0) {
        const report = problems.join('\n');
        await testInfo.attach('requetes-en-echec.txt', { body: report, contentType: 'text/plain' });
        console.warn(`[E2E] requêtes en échec pendant « ${testInfo.title} » :\n${report}`);
      }
    },
    { auto: true },
  ],
  // Plafond d'un test porté à 5 minutes : une inscription complète enchaîne le serveur, le service d'authentification, la base,
  // Mailpit et deux navigations ; sur un poste chargé (Docker, navigateurs, antivirus) ou en veille moderne de Windows, une
  // étape peut durer plus de 30 secondes sans qu'il y ait le moindre défaut (constaté le 20/11/2026), et une inscription
  // peut être rejouée (helpers/signup-flow.ts : trois envois, 90 secondes d'attente au plus chacun). C'est un PLAFOND, pas une
  // attente : une exécution normale dure quelques secondes, et les erreurs attendues s'affichent immédiatement.
  slowStack: [
    async ({}, provide, testInfo) => {
      testInfo.setTimeout(300_000);
      await provide();
    },
    { auto: true },
  ],
  extraHTTPHeaders: async ({ clientIp }, provide) => {
    await provide({ 'x-vercel-forwarded-for': clientIp });
  },
});

/**
 * Délai des vérifications : 30 secondes au lieu de 5. Une inscription traverse le serveur, le service d'authentification, la
 * base et la gâchette d'inscription : la toute première requête après le démarrage de la pile peut dépasser 5 secondes sans
 * qu'il y ait le moindre défaut. Les erreurs attendues, elles, s'affichent immédiatement.
 */
export const expect = baseExpect.configure({ timeout: 30_000 });

/** Adresse e-mail unique par test (domaine réservé aux essais : jamais d'envoi réel). */
export function uniqueEmail(label: string): string {
  return `e2e-${label}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}@exemple.test`;
}

/** Mot de passe d'essai : seul ce fichier de tests le connaît, jamais écrit ailleurs ni journalisé par le serveur. */
export const TEST_PASSWORD = 'Essai-Parcours-2026';
