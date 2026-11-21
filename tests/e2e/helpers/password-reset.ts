import type { Browser, BrowserContext, Page } from '@playwright/test';
import { readActivity } from './accounts';
import { expect } from './fixtures';
import { hmacKey, mailpitUrl } from './local-stack';
import {
  encodePendingReset,
  PENDING_RESET_COOKIE,
} from '../../../src/features/auth/services/password-reset-state';

/**
 * Aides des parcours de récupération et de modification du mot de passe (prompt 12) : lecture des e-mails dans Mailpit, faux défi
 * Turnstile côté navigateur, remplissage des formulaires. Les clés et le faux service de validation de Cloudflare sont ceux de la
 * configuration de test (playwright.config.ts, tests/e2e/helpers/mock-turnstile.mjs) : aucun appel réel à Cloudflare.
 */

export const SERVER_ORIGIN = 'http://localhost:3100';
export const NEW_PASSWORD = 'Nouveau-Parcours-2026';
export const RESET_SUBJECT = 'Votre code de réinitialisation Nearesto';
export const NOTIFICATION_SUBJECT = 'Votre mot de passe Nearesto a été modifié';

/** Jeton factice accepté par le faux service (comme celui que Cloudflare publie pour ses clés de test) et jeton « déjà utilisé ». */
export const DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
export const SPENT_TOKEN = 'XXXX.SPENT.TOKEN.XXXX';

const RESET_CODE_PATTERN = /Votre code de réinitialisation\s*:\s*\*?(\d{6})\*?/;

// ---------------------------------------------------------------------------------------------------------------------
// Mailpit
// ---------------------------------------------------------------------------------------------------------------------

type Mail = { id: string; subject: string; text: string; date: number };

/** Messages reçus pour cette adresse, du PLUS RÉCENT au plus ancien. */
async function mailsFor(email: string): Promise<Mail[]> {
  const search = await fetch(
    `${mailpitUrl()}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
  );
  const { messages } = (await search.json()) as { messages: Array<{ ID: string }> };
  const mails: Mail[] = [];
  for (const { ID } of messages) {
    const response = await fetch(`${mailpitUrl()}/api/v1/message/${ID}`);
    const {
      Subject,
      Text,
      Date: sentAt,
    } = (await response.json()) as {
      Subject: string;
      Text: string;
      Date: string;
    };
    mails.push({ id: ID, subject: Subject, text: Text, date: Date.parse(sentAt) });
  }
  return mails.sort((a, b) => b.date - a.date);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Nombre de messages reçus pour cette adresse avec cet objet. */
export async function countMails(email: string, subject: string): Promise<number> {
  return (await mailsFor(email)).filter((mail) => mail.subject === subject).length;
}

/** Attend (20 s au plus) qu'au moins `count` messages avec cet objet soient arrivés pour cette adresse. */
export async function waitForMails(email: string, subject: string, count = 1): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if ((await countMails(email, subject)) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(
    `Moins de ${count} message(s) « ${subject} » reçu(s) dans Mailpit pour l’adresse d’essai.`,
  );
}

/**
 * Nombre de messages avec cet objet une fois STABLE : plus aucun nouveau message pendant `quietMs`. Le service d'authentification
 * local peut répondre trop tard (504) alors que son envoi aboutit, et l'application retente alors l'envoi (une fois) : un second
 * message peut donc suivre le premier (en ligne, le délai minimal de 60 secondes du service le refuse). Un test qui compte les
 * messages compare donc des nombres STABILISÉS, jamais des nombres instantanés.
 */
export async function settledMailCount(
  email: string,
  subject: string,
  quietMs = 2500,
): Promise<number> {
  let count = await countMails(email, subject);
  let stableSince = Date.now();
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    await pause(400);
    const current = await countMails(email, subject);
    if (current !== count) {
      count = current;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= quietMs) {
      return count;
    }
  }
  return count;
}

/** Attend qu'au moins `atLeast` messages soient arrivés, puis que leur nombre soit stable ; retourne ce nombre. */
export async function waitForSettledMails(
  email: string,
  subject: string,
  atLeast: number,
): Promise<number> {
  await waitForMails(email, subject, atLeast);
  return settledMailCount(email, subject);
}

/**
 * Code à six chiffres du DERNIER message de réinitialisation (le seul valable : chaque envoi remplace le code précédent), en
 * attendant son arrivée (20 s au plus) puis qu'aucun message plus récent n'arrive pendant 1,5 s (envoi retardé ou retenté).
 * `exclude` : codes déjà lus.
 */
export async function waitForResetCode(email: string, exclude: string[] = []): Promise<string> {
  const newestCode = async (): Promise<string | undefined> => {
    for (const mail of await mailsFor(email)) {
      const code =
        mail.subject === RESET_SUBJECT ? RESET_CODE_PATTERN.exec(mail.text)?.[1] : undefined;
      if (code && !exclude.includes(code)) return code;
    }
    return undefined;
  };

  const deadline = Date.now() + 20_000;
  let newest = await newestCode();
  while (!newest && Date.now() < deadline) {
    await pause(300);
    newest = await newestCode();
  }
  if (!newest) {
    throw new Error(
      'Aucun nouveau code de réinitialisation reçu dans Mailpit pour l’adresse d’essai.',
    );
  }
  let stableSince = Date.now();
  while (Date.now() - stableSince < 1500) {
    await pause(300);
    const latest = await newestCode();
    if (latest && latest !== newest) {
      newest = latest;
      stableSince = Date.now();
    }
  }
  return newest;
}

/** Vérifie, après un court délai, qu'AUCUN message de réinitialisation n'est arrivé (une absence ne se prouve que par l'attente). */
export async function expectNoResetMail(email: string, waitMs = 2500): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  expect(
    await countMails(email, RESET_SUBJECT),
    `un code de réinitialisation est arrivé pour ${email}`,
  ).toBe(0);
}

// ---------------------------------------------------------------------------------------------------------------------
// Faux défi Turnstile (navigateur)
// ---------------------------------------------------------------------------------------------------------------------

type TurnstileStub = {
  /** Jetons remis, dans l'ordre, par les widgets successifs ; le dernier est répété. */
  tokens?: string[];
  /**
   * « solve » : le widget remet son jeton tout seul ; « manual » : il attend que le test le remette (`solveTurnstile`) ;
   * « error » : le widget signale une erreur ; « block » : le script de Cloudflare ne se charge pas (réseau coupé).
   */
  mode?: 'solve' | 'manual' | 'error' | 'block';
};

/** Remet le jeton au rappel du widget affiché (mode « manual » du faux défi). */
export async function solveTurnstile(page: Page, token = DUMMY_TOKEN): Promise<void> {
  await page.evaluate(
    (value) =>
      (window as unknown as { __turnstileCallback: (t: string) => void }).__turnstileCallback(
        value,
      ),
    token,
  );
}

/** Ce que la page a demandé au faux widget (clé, langue, taille), dans l'ordre des rendus. */
export async function turnstileRenders(page: Page) {
  return page.evaluate(
    () =>
      (
        window as unknown as {
          __turnstileRenders?: Array<{ sitekey: string; language: string; size: string }>;
        }
      ).__turnstileRenders ?? [],
  );
}

/**
 * Remplace le script de Cloudflare par un faux, SANS réseau : `turnstile.render` remet un jeton à la page (ou signale une erreur),
 * comme le ferait le widget. La page charge bien le script depuis l'origine de Cloudflare (la CSP de la page doit l'autoriser :
 * seul le contenu est remplacé, pas l'adresse). Retourne la liste des adresses de Cloudflare demandées par la page.
 */
export async function stubTurnstile(
  page: Page,
  options: TurnstileStub = {},
): Promise<{ requests: string[] }> {
  const { tokens = [DUMMY_TOKEN], mode = 'solve' } = options;
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https://challenges.cloudflare.com/'))
      requests.push(request.url());
  });

  const script = `
    (function () {
      var tokens = ${JSON.stringify(tokens)};
      var renders = 0;
      window.__turnstileRenders = [];
      window.turnstile = {
        render: function (container, options) {
          var token = tokens[Math.min(renders, tokens.length - 1)];
          renders += 1;
          window.__turnstileRenders.push({ sitekey: options.sitekey, language: options.language, size: options.size });
          container.setAttribute('data-stub-widget', String(renders));
          window.__turnstileCallback = options.callback;
          if (${JSON.stringify(mode)} === 'manual') return 'stub-widget-' + renders;
          setTimeout(function () {
            if (${JSON.stringify(mode)} === 'error') options['error-callback'] && options['error-callback']();
            else options.callback(token);
          }, 60);
          return 'stub-widget-' + renders;
        },
        remove: function () {}
      };
    })();
  `;

  await page.route('https://challenges.cloudflare.com/**', async (route) => {
    if (mode === 'block') return route.abort('internetdisconnected');
    return route.fulfill({ status: 200, contentType: 'application/javascript', body: script });
  });
  return { requests };
}

// ---------------------------------------------------------------------------------------------------------------------
// Formulaires
// ---------------------------------------------------------------------------------------------------------------------

/** Réponse de l'action serveur déclenchée par le prochain envoi de formulaire (pour comparer deux réponses). */
function nextActionResponse(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.request().headers()['next-action'] !== undefined,
  );
}

/** Ouvre « mot de passe oublié » (page prête : le bouton n'est actif qu'une fois la page hydratée). */
export async function openForgotPassword(page: Page): Promise<void> {
  await page.goto('/fr/forgot-password');
  await expect(page.getByRole('button', { name: 'Recevoir le code' })).toBeEnabled();
}

/**
 * Résultat de l'action serveur dans le corps de sa réponse. Le corps contient aussi l'arbre de la page rendue de nouveau
 * (identifiants de morceaux de code, hauteurs) qui peut varier d'une requête à l'autre : seule la ligne du RÉSULTAT
 * (`{"ok":…}`) est comparable.
 */
export function actionResult(body: string): string {
  const line = body.split('\n').find((candidate) => /^[0-9a-f]+:\{"ok":/.test(candidate));
  if (!line) throw new Error('Résultat de l’action introuvable dans la réponse du serveur.');
  return line.replace(/^[0-9a-f]+:/, '');
}

/** Saisit l'adresse et envoie la demande ; retourne le RÉSULTAT de l'action serveur (voir `actionResult`). */
export async function submitForgotPassword(page: Page, email: string): Promise<string> {
  await page.locator('#forgot-email').fill(email);
  const answered = nextActionResponse(page);
  await page.getByRole('button', { name: 'Recevoir le code' }).click();
  return actionResult(await (await answered).text());
}

/** Demande complète : ouvre la page, saisit l'adresse, envoie, attend la page de saisie du code. */
export async function requestReset(page: Page, email: string): Promise<string> {
  await openForgotPassword(page);
  const body = await submitForgotPassword(page, email);
  await expect(page).toHaveURL(/\/fr\/reset-password$/);
  return body;
}

/** Saisit le code reçu et l'envoie ; attend la réponse du serveur. */
export async function submitCode(page: Page, code: string): Promise<void> {
  await expect(page.getByRole('button', { name: 'Valider le code' })).toBeEnabled();
  await page.getByLabel('Code reçu par e-mail').fill(code);
  const answered = nextActionResponse(page);
  await page.getByRole('button', { name: 'Valider le code' }).click();
  await answered;
}

/** Choisit le nouveau mot de passe (étape « nouveau mot de passe » de la page de réinitialisation) et l'envoie. */
export async function submitNewPassword(
  page: Page,
  password: string,
  confirmation = password,
): Promise<void> {
  await page.locator('#reset-password').fill(password);
  await page.locator('#reset-confirm-password').fill(confirmation);
  const answered = nextActionResponse(page);
  await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
  await answered;
}

/** Réinitialisation complète jusqu'à l'écran « Mot de passe changé ». Retourne le code utilisé. */
export async function completeReset(
  page: Page,
  email: string,
  password = NEW_PASSWORD,
): Promise<string> {
  await requestReset(page, email);
  const code = await waitForResetCode(email);
  await submitCode(page, code);
  await expect(page.locator('#reset-password')).toBeVisible();
  await submitNewPassword(page, password);
  await expect(page.getByText('Mot de passe changé', { exact: true })).toBeVisible();
  return code;
}

/** Remplit le formulaire « changer mon mot de passe » de « Mon profil » et l'envoie ; attend la réponse du serveur. */
export async function submitPasswordChange(
  page: Page,
  values: { current: string; password: string; confirmation?: string },
): Promise<void> {
  await page.locator('#change-current-password').fill(values.current);
  await page.locator('#change-password').fill(values.password);
  await page.locator('#change-confirm-password').fill(values.confirmation ?? values.password);
  const answered = nextActionResponse(page);
  await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
  await answered;
}

// ---------------------------------------------------------------------------------------------------------------------
// Contextes et cookies
// ---------------------------------------------------------------------------------------------------------------------

/** Un second navigateur (autre session), avec l'adresse IP du test : les limites par adresse IP restent propres au test. */
export function newSessionContext(browser: Browser, clientIp: string): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: SERVER_ORIGIN,
    extraHTTPHeaders: { 'x-vercel-forwarded-for': clientIp },
  });
}

/** Cookie « demande en cours » du navigateur, tel qu'il est (valeur signée), ou nul. */
export async function readPendingResetCookie(context: BrowserContext) {
  return (await context.cookies()).find((cookie) => cookie.name === PENDING_RESET_COOKIE);
}

/** Pose un cookie « demande en cours » SIGNÉ pour cette adresse, daté de `sentAtMs` (pour vieillir ou rejouer une demande). */
export async function setPendingResetCookie(
  context: BrowserContext,
  email: string,
  sentAtMs: number,
): Promise<void> {
  await context.addCookies([
    {
      name: PENDING_RESET_COOKIE,
      value: encodePendingReset({ email, sentAt: sentAtMs }, hmacKey()),
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

/**
 * Attend l'ouverture du tableau de bord après une réinitialisation. En cas d'échec, l'erreur dit CE QUE le navigateur détenait
 * (noms des cookies, suivi d'activité décodé) : un échec intermittent de session se diagnostique avec ces deux éléments.
 */
export async function expectDashboardOpen(page: Page, context: BrowserContext): Promise<void> {
  try {
    await expect(page).toHaveURL(/\/fr\/dashboard$/);
  } catch (error) {
    const names = (await context.cookies()).map((cookie) => cookie.name).join(', ');
    const activity = JSON.stringify(await readActivity(context));
    throw new Error(
      `Tableau de bord non ouvert (page : ${page.url()}) ; cookies : ${names} ; suivi d’activité : ${activity}\n${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
