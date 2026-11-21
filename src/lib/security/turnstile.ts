/**
 * Vérification d'un jeton Cloudflare Turnstile, côté serveur (docs/security.md, section 6.3).
 *
 * Pourquoi l'application vérifie elle-même le jeton, au lieu d'activer la protection CAPTCHA de Supabase Auth : le réglage de
 * Supabase est un réglage du PROJET (il protège les formulaires de connexion, d'inscription et de réinitialisation, pas une
 * demande précise) ; or le défi ne doit apparaître qu'APRÈS des demandes répétées, pour ne pas alourdir le parcours normal. La
 * décision « défi requis » est donc prise par l'application, qui contrôle le jeton auprès de Cloudflare (point d'accès
 * `siteverify`, documenté : https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).
 *
 * Module PUR : configuration, `fetch` et horloge sont des paramètres (les tests n'ont besoin d'aucun réseau). Ni le jeton ni la
 * clé secrète ne sont jamais écrits dans un journal : seuls les codes d'erreur de Cloudflare le sont, par l'appelant.
 */

/** Point d'accès de validation de Cloudflare. */
export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Taille maximale d'un jeton (Cloudflare : 2048 caractères). */
export const TURNSTILE_TOKEN_MAX_LENGTH = 2048;

/** Délai d'attente de Cloudflare : au-delà, le service est déclaré indisponible (réponse d'erreur, jamais un laissez-passer). */
const VERIFY_TIMEOUT_MS = 5000;

/**
 * Résultat d'une vérification :
 *  - `valid` : jeton accepté (première utilisation, non expiré) ;
 *  - `invalid` : jeton refusé (faux, expiré après cinq minutes, déjà utilisé) : le visiteur doit refaire le défi ;
 *  - `unavailable` : Cloudflare injoignable, en erreur, ou clé secrète refusée (défaut de configuration). JAMAIS traité
 *    comme une réussite : le défi ne se contourne pas par une panne.
 */
export type TurnstileVerdict =
  | { status: 'valid' }
  | { status: 'invalid'; errorCodes: string[] }
  | { status: 'unavailable'; reason: string };

/** Codes d'erreur qui signifient « ce jeton-là est mauvais » (le reste est un incident ou une erreur de configuration). */
const INVALID_TOKEN_CODES = new Set([
  'missing-input-response',
  'invalid-input-response',
  'timeout-or-duplicate',
]);

/**
 * Adresse de validation. Tests de parcours (Playwright) UNIQUEMENT : un faux service local remplace Cloudflare, pour que les
 * tests ne dépendent d'aucun réseau. Double verrou, comme `E2E_TRUST_IP_HEADER` (client-ip.ts) : l'environnement doit être
 * « local » ET l'adresse doit désigner la machine locale en HTTP ; en préproduction et en production, la variable est sans
 * effet même si elle était posée par erreur.
 */
export function turnstileVerifyUrl(env: Record<string, string | undefined> = process.env): string {
  const override = env.E2E_TURNSTILE_VERIFY_URL;
  if (
    env.APP_ENV === 'local' &&
    override &&
    /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?\/[A-Za-z0-9._~/-]*$/.test(override)
  ) {
    return override;
  }
  return TURNSTILE_VERIFY_URL;
}

export type VerifyTurnstileInput = {
  token: string;
  /** Clé secrète du widget (TURNSTILE_SECRET_KEY). */
  secret: string;
  /** Adresse IP du visiteur, si elle est connue (facultative pour Cloudflare). */
  remoteIp?: string | undefined;
  verifyUrl?: string;
  fetchImpl?: typeof fetch;
};

type SiteVerifyResponse = { success?: unknown; 'error-codes'?: unknown };

export async function verifyTurnstileToken(input: VerifyTurnstileInput): Promise<TurnstileVerdict> {
  const { token, secret } = input;
  // Jeton vide ou démesuré : refusé sans appel réseau.
  if (token.length === 0 || token.length > TURNSTILE_TOKEN_MAX_LENGTH) {
    return { status: 'invalid', errorCodes: ['invalid-input-response'] };
  }

  const fetchImpl = input.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(input.verifyUrl ?? turnstileVerifyUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret,
        response: token,
        ...(input.remoteIp && input.remoteIp !== 'unknown' ? { remoteip: input.remoteIp } : {}),
      }),
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (error) {
    return { status: 'unavailable', reason: error instanceof Error ? error.name : 'erreur réseau' };
  }

  let body: SiteVerifyResponse;
  try {
    body = (await response.json()) as SiteVerifyResponse;
  } catch {
    return { status: 'unavailable', reason: `réponse illisible (statut ${response.status})` };
  }
  if (body === null || typeof body !== 'object') {
    return { status: 'unavailable', reason: `réponse inattendue (statut ${response.status})` };
  }

  if (body.success === true) return { status: 'valid' };

  const errorCodes = Array.isArray(body['error-codes'])
    ? body['error-codes'].filter((code): code is string => typeof code === 'string').slice(0, 10)
    : [];
  // Une réponse d'échec qui ne désigne pas le jeton (clé secrète refusée, requête mal formée, erreur interne) est un incident :
  // le visiteur n'y est pour rien et un nouveau défi n'y changerait rien.
  if (errorCodes.length > 0 && errorCodes.every((code) => INVALID_TOKEN_CODES.has(code))) {
    return { status: 'invalid', errorCodes };
  }
  if (errorCodes.length === 0 && response.ok) return { status: 'invalid', errorCodes };
  return {
    status: 'unavailable',
    reason: `codes ${errorCodes.join(',') || 'aucun'} (statut ${response.status})`,
  };
}
