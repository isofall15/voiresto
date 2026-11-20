import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Envoi du formulaire d'inscription, comme le ferait un utilisateur à qui la page répond « Une erreur est survenue.
 * Réessayez dans un instant » : il réessaie (sa saisie est conservée).
 *
 * Pourquoi : le service d'authentification local met fin à toute requête qui dépasse 10 secondes (réponse 504). Sur un poste
 * chargé (Docker, navigateurs, antivirus) ou en veille moderne de Windows, cela arrive pour l'envoi de l'e-mail de
 * confirmation (constaté le 20/11/2026 : de 10 à 47 secondes). L'application répond alors par son message générique, et
 * l'essai suivant réussit. La toute première inscription après le démarrage du serveur peut en outre durer plus de 30
 * secondes (chargement à froid du serveur et de la pile).
 *
 * Ce n'est PAS un contournement silencieux :
 *  - seul le message générique d'erreur interne déclenche un nouvel essai (jamais une limite de débit, une erreur de champ
 *    ou un autre message : ceux-là font échouer le test) ;
 *  - trois essais au plus, puis le test échoue en citant le message affiché ;
 *  - une réponse qui n'arrive pas en 90 secondes fait échouer le test (pendant l'attente le bouton reste inactif : on ne
 *    peut pas rejouer un envoi qui n'a pas de réponse) ;
 *  - chaque nouvel essai est écrit dans la sortie du test et dans ses annotations, donc visible dans le rapport ;
 *  - le nombre d'envois est renvoyé : un envoi refusé par ce délai a pu envoyer son e-mail avant d'échouer, et les tests qui
 *    comptent les e-mails en tiennent compte.
 */
const GENERIC_ERROR = /Une erreur est survenue|حدث خطأ/;
const MAX_ATTEMPTS = 3;
const WAIT_PER_ATTEMPT_MS = 90_000;

/** Envoie le formulaire jusqu'à l'ouverture de la page de vérification. Renvoie le nombre d'envois (1 = aucun nouvel essai). */
export async function submitSignUp(page: Page): Promise<number> {
  // L'unique formulaire de la page d'inscription : son bouton d'envoi, quelle que soit la langue.
  const submit = page.locator('form button[type="submit"]');

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await submit.click();

    let failure = '';
    const deadline = Date.now() + WAIT_PER_ATTEMPT_MS;
    while (Date.now() < deadline) {
      if (/\/verify-email$/.test(page.url())) return attempt;
      const alert = page.getByRole('alert').filter({ hasText: GENERIC_ERROR }).first();
      if (await alert.isVisible()) {
        failure = (await alert.innerText()).replace(/\s+/g, ' ').trim();
        break;
      }
      await page.waitForTimeout(250);
    }

    if (!failure || attempt === MAX_ATTEMPTS) {
      throw new Error(
        failure
          ? `Inscription refusée après ${attempt} essai(s) : ${failure}`
          : `La page de vérification ne s'est pas ouverte en ${WAIT_PER_ATTEMPT_MS / 1000} s (page : ${page.url()}).`,
      );
    }

    const note = `essai ${attempt} refusé (« ${failure} »), nouvel essai`;
    test.info().annotations.push({ type: 'inscription rejouée', description: note });
    console.warn(`[E2E] inscription rejouée : ${note}`);
    await expect(submit).toBeEnabled();
  }

  // Inatteignable : la dernière itération renvoie ou lève une erreur. Garde pour le compilateur.
  throw new Error('Inscription : nombre d’essais épuisé.');
}

/**
 * Pause avant de renvoyer après un renvoi refusé : le serveur limite les renvois à UN par minute et par adresse e-mail
 * (src/lib/security/rate-limit.ts, resendCode) et COMPTE le renvoi refusé ; réessayer plus tôt n'afficherait que le compte à
 * rebours.
 */
const RESEND_PAUSE_MS = 65_000;

/**
 * Clic sur « Renvoyer le code » jusqu'à la confirmation « Un nouveau code a été envoyé. ». Même principe et mêmes garanties que
 * `submitSignUp` : si le serveur répond par le message générique (délai de 10 secondes dépassé par le service d'authentification),
 * l'utilisateur réessaie, mais seulement ce message déclenche un nouvel essai, trois essais au plus, chaque nouvel essai est
 * annoté et écrit dans la sortie du test. Seule différence : la limite d'un renvoi par minute impose d'attendre 65 secondes
 * avant de recommencer, comme le ferait l'utilisateur. Renvoie le nombre de clics (1 = aucun nouvel essai).
 */
export async function resendCode(page: Page): Promise<number> {
  const resend = page.getByRole('button', { name: 'Renvoyer le code' });
  const confirmation = page.getByText('Un nouveau code a été envoyé.');
  const alert = page.getByRole('alert').filter({ hasText: GENERIC_ERROR }).first();

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    await expect(resend).toBeEnabled();
    await resend.click();

    let failure = '';
    const deadline = Date.now() + WAIT_PER_ATTEMPT_MS;
    while (Date.now() < deadline) {
      if (await confirmation.isVisible()) return attempt;
      if (await alert.isVisible()) {
        failure = (await alert.innerText()).replace(/\s+/g, ' ').trim();
        break;
      }
      await page.waitForTimeout(250);
    }

    if (!failure || attempt === MAX_ATTEMPTS) {
      throw new Error(
        failure
          ? `Renvoi refusé après ${attempt} essai(s) : ${failure}`
          : `La confirmation du renvoi n'est pas apparue en ${WAIT_PER_ATTEMPT_MS / 1000} s (page : ${page.url()}).`,
      );
    }

    const note = `essai ${attempt} refusé (« ${failure} »), nouvel essai dans ${RESEND_PAUSE_MS / 1000} s`;
    test.info().annotations.push({ type: 'renvoi rejoué', description: note });
    console.warn(`[E2E] renvoi rejoué : ${note}`);
    await page.waitForTimeout(RESEND_PAUSE_MS);
  }

  // Inatteignable : la dernière itération renvoie ou lève une erreur. Garde pour le compilateur.
  throw new Error('Renvoi : nombre d’essais épuisé.');
}
