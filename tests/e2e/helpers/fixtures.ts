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

export const test = base.extend<{ clientIp: string; slowStack: void }>({
  clientIp: async ({}, provide) => {
    await provide(randomPrivateIp());
  },
  // Délai d'un test porté à 90 secondes : une inscription complète enchaîne le serveur, le service d'authentification, la base,
  // Mailpit et deux navigations ; sur un poste chargé (Docker, deux navigateurs, antivirus), chaque étape peut prendre plusieurs
  // secondes sans qu'il y ait le moindre défaut. Les erreurs attendues, elles, s'affichent immédiatement.
  slowStack: [
    async ({}, provide, testInfo) => {
      testInfo.setTimeout(90_000);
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
