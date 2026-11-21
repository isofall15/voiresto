import type { BrowserContext, Page } from '@playwright/test';
import { expect, test, TEST_PASSWORD, uniqueEmail } from './fixtures';
import { adminClient, hmacKey } from './local-stack';
import {
  decodeActivity,
  encodeActivity,
  SESSION_ACTIVITY_COOKIE,
  type SessionActivity,
} from '../../../src/lib/security/session-activity';

/**
 * Comptes d'essai des parcours de connexion et de profil : créés avec la clé de service locale (adresse déjà confirmée, profil
 * et rôle créés par la gâchette d'inscription), supprimés à la fin du test. Jamais utilisés hors de la pile locale.
 */
const admin = adminClient();

export type TestAccount = { id: string; email: string; password: string };

const created: string[] = [];

/** Nombre d'essais de la création d'un compte quand le service d'authentification répond « trop long » (voir ci-dessous). */
const CREATE_ACCOUNT_ATTEMPTS = 3;

/**
 * Erreur PASSAGÈRE du service d'authentification local : il met fin à toute requête de plus de 10 secondes (réponse 504,
 * `AuthRetryableFetchError`), ce qui arrive sur un poste chargé, surtout pour la toute première requête d'une série (constaté le
 * 21/11/2026 : un blocage de 15,8 secondes de la base a fait échouer la création du compte d'un test, avant tout code de
 * l'application). Une erreur du service d'authentification de la famille 5xx se rejoue ; toute autre erreur est un vrai échec.
 */
function isTransientAuthError(error: { name?: string; status?: number } | null): boolean {
  return error !== null && (error.name === 'AuthRetryableFetchError' || (error.status ?? 0) >= 500);
}

type AccountOptions = {
  fullName?: string;
  phone?: string;
  confirmed?: boolean;
  role?: 'restaurateur' | 'admin';
};

/** Une tentative de création du compte Auth (le profil et le rôle sont créés dans la même transaction, par la gâchette). */
function createAuthUser(email: string, options: AccountOptions) {
  return admin.auth.admin.createUser({
    email,
    password: TEST_PASSWORD,
    email_confirm: options.confirmed ?? true,
    user_metadata: {
      full_name: options.fullName ?? 'Awa Diop',
      ...(options.phone ? { phone: options.phone } : {}),
    },
  });
}

/**
 * Compte confirmé (par défaut « restaurateur » : rôle attribué par la gâchette d'inscription).
 *
 * La création est rejouée (deux fois au plus) après une erreur passagère du service d'authentification, avec une NOUVELLE adresse
 * à chaque essai : le compte a pu être créé malgré la réponse tardive, et une même adresse serait alors refusée. Chaque essai
 * supplémentaire est signalé (annotation du test et sortie standard : « compte rejoué »). Un compte créé par un essai sans
 * réponse reste en base : les adresses « e2e-… » sont purgées avant chaque série (voir la boucle de répétition).
 */
export async function createAccount(
  label: string,
  options: AccountOptions = {},
): Promise<TestAccount> {
  let email = uniqueEmail(label);
  let result = await createAuthUser(email, options);
  for (
    let attempt = 2;
    attempt <= CREATE_ACCOUNT_ATTEMPTS && isTransientAuthError(result.error);
    attempt++
  ) {
    const note = `compte « ${label} », essai ${attempt} sur ${CREATE_ACCOUNT_ATTEMPTS} (${result.error?.message ?? 'erreur passagère'})`;
    test.info().annotations.push({ type: 'compte rejoué', description: note });
    console.warn(`[E2E] compte rejoué : ${note}`);
    email = uniqueEmail(label);
    result = await createAuthUser(email, options);
  }
  expect(result.error, `création du compte ${label}`).toBeNull();
  const id = result.data.user?.id as string;
  created.push(id);

  if (options.role === 'admin') {
    expect((await admin.from('user_roles').delete().eq('user_id', id)).error).toBeNull();
    expect((await admin.from('user_roles').insert({ user_id: id, role: 'admin' })).error).toBeNull();
  }
  return { id, email, password: TEST_PASSWORD };
}

/** Supprime tous les comptes créés par ce fichier de tests (le profil et les rôles partent avec le compte). */
export async function deleteCreatedAccounts(): Promise<void> {
  for (const id of created.splice(0)) await admin.auth.admin.deleteUser(id);
}

/** Supprime aussi un compte créé hors de `createAccount` (par l'inscription dans le navigateur). */
export async function deleteAccountByEmail(email: string): Promise<void> {
  const profile = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
  if (profile.data?.id) await admin.auth.admin.deleteUser(profile.data.id as string);
}

/** Profil lu dans la base avec la clé de service (vérification du contenu réel). */
export async function readProfile(id: string) {
  const { data, error } = await admin
    .from('profiles')
    .select('full_name, email, phone, preferred_locale, is_active')
    .eq('id', id)
    .single();
  expect(error).toBeNull();
  return data as {
    full_name: string;
    email: string;
    phone: string | null;
    preferred_locale: string;
    is_active: boolean;
  };
}

/** Suspend un compte (état du compte : seule une administration peut le faire dans l'application ; l'essai passe par la clé de service). */
export async function suspendAccount(id: string): Promise<void> {
  expect((await admin.from('profiles').update({ is_active: false }).eq('id', id)).error).toBeNull();
}

// ---------------------------------------------------------------------------------------------------------
// Parcours de connexion dans le navigateur
// ---------------------------------------------------------------------------------------------------------

/** Ouvre la page de connexion (prête : le bouton n'est actif qu'une fois la page hydratée). */
export async function openLogin(page: Page, path = '/fr/login'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeEnabled();
}

/** Saisit l'adresse et le mot de passe puis envoie le formulaire de connexion. */
export async function submitLogin(page: Page, email: string, password: string): Promise<void> {
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

/**
 * Envoie le formulaire de connexion et ATTEND la réponse du serveur (l'action serveur) : sans cela, un test qui enchaîne
 * plusieurs tentatives pourrait confondre le message d'une tentative avec celui de la précédente.
 */
export async function submitLoginAndWait(page: Page, email: string, password: string): Promise<void> {
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.request().headers()['next-action'] !== undefined,
  );
  await submitLogin(page, email, password);
  await answered;
}

/** Connexion complète jusqu'au tableau de bord. */
export async function logIn(page: Page, account: TestAccount): Promise<void> {
  await openLogin(page);
  await submitLogin(page, account.email, account.password);
  await expect(page).toHaveURL(/\/fr\/dashboard$/);
  await expect(page.getByRole('heading', { name: /Bienvenue/ })).toBeVisible();
}

// ---------------------------------------------------------------------------------------------------------
// Cookies de session
// ---------------------------------------------------------------------------------------------------------

/** Cookie de session de Supabase du navigateur (« sb-<projet>-auth-token »), ou nul. */
export async function supabaseSessionCookies(context: BrowserContext) {
  return (await context.cookies()).filter((cookie) => /^sb-.+-auth-token(\.\d+)?$/.test(cookie.name));
}

/** Suivi d'activité de la session : valeur décodée du cookie signé, ou nulle. */
export async function readActivity(context: BrowserContext): Promise<SessionActivity | null> {
  const cookie = (await context.cookies()).find((entry) => entry.name === SESSION_ACTIVITY_COOKIE);
  return decodeActivity(cookie?.value, hmacKey());
}

/**
 * Vieillit la session du navigateur : remplace le cookie d'activité par un cookie SIGNÉ dont le début de session et la dernière
 * activité remontent à `idleMs` millisecondes (par défaut), comme si l'utilisateur n'avait rien fait depuis ce temps. La limite
 * d'inactivité du cookie est conservée (7 jours pour un restaurateur, 30 minutes pour un administrateur).
 */
export async function ageSession(
  context: BrowserContext,
  idleMs: number,
  options: { startedAgoMs?: number } = {},
): Promise<void> {
  const current = await readActivity(context);
  expect(current, 'cookie d’activité présent avant de le vieillir').not.toBeNull();
  const now = Date.now();
  const aged: SessionActivity = {
    ...(current as SessionActivity),
    startedAt: now - (options.startedAgoMs ?? idleMs),
    lastActivity: now - idleMs,
  };
  await context.addCookies([
    {
      name: SESSION_ACTIVITY_COOKIE,
      value: encodeActivity(aged, hmacKey()),
      domain: 'localhost',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}
