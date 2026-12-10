import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, RATE_LIMIT_RULES, type RateLimiter } from '@/lib/security/rate-limit';
import {
  ADMIN_IDLE_SECONDS,
  RESTAURATEUR_IDLE_SECONDS,
  SESSION_ACTIVITY_COOKIE,
  decodeActivity,
} from '@/lib/security/session-activity';
import { decodePending, PENDING_COOKIE_NAME } from '../services/pending-verification';
import { secondsUntilResend } from '../services/otp';

vi.mock('server-only', () => ({}));

const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';
const EMAIL = 'awa@exemple.test';
const PASSWORD = 'Essai-2026-mdp';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const MINUTE = 60_000;

// Doubles des services liés à l'environnement : contexte de la requête (adresse IP modifiable par les tests) et limiteur.
let limiter: RateLimiter = new MemoryRateLimiter();
let currentIp = '41.82.10.5';
let currentFetchSite: string | null = null;
vi.mock('@/lib/security/services', async () => {
  const { hmacHex } = await import('@/lib/security/hash');
  return {
    getHmacKey: () => HMAC_KEY,
    hashWithServerKey: (value: string) => hmacHex(HMAC_KEY, value),
    getRateLimiter: () => limiter,
    getRequestContext: async () => ({
      requestId: 'req_essai',
      ip: currentIp,
      ipHash: 'b'.repeat(64),
      origin: null,
      fetchSite: currentFetchSite,
    }),
  };
});

// Cookies de la requête : une table avec les options du dernier cookie écrit.
const cookieJar = new Map<string, string>();
let lastCookieOptions: Record<string, unknown> = {};
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
    getAll: () => [...cookieJar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      cookieJar.set(name, value);
      lastCookieOptions = options;
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  }),
}));
vi.mock('@/lib/env/server', () => ({ serverEnv: { APP_ENV: 'local' } }));

// Service d'authentification (Supabase Auth) : trois appels, simulés.
const authClient = {
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
  getUser: vi.fn(),
};
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: authClient }) }));

// Rôles et état du compte (lecture de la base, simulée).
const loadIdentity = vi.fn();
vi.mock('@/lib/security/identity', () => ({ loadIdentity }));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

// Durée minimale d'un échec de connexion (faille F8) : doublée pour ne pas attendre réellement dans chaque test ; la logique
// elle-même est testée dans response-timing.test.ts. Ici on prouve QUE l'action la demande, et QUAND.
const holdMinimumDuration = vi.fn<(startedAt: number, minimumMs: number) => Promise<void>>();
vi.mock('../services/response-timing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/response-timing')>()),
  holdMinimumDuration,
}));

const { signInAction } = await import('../actions/sign-in');
const { MIN_FAILED_LOGIN_MS } = await import('../services/response-timing');
const { signOutAction } = await import('../actions/sign-out');

/** Erreur du service d'authentification : son message cite l'adresse et le mot de passe, pour prouver qu'ils ne fuient pas. */
const authError = (status: number, code: string) => ({
  name: 'AuthApiError',
  status,
  code,
  message: `échec pour ${EMAIL} avec ${PASSWORD}`,
});

const validInput = { email: EMAIL, password: PASSWORD, locale: 'fr' as const };

let logged: LogEntry[];

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  currentIp = '41.82.10.5';
  currentFetchSite = null;
  cookieJar.clear();
  lastCookieOptions = {};
  authClient.signInWithPassword.mockReset().mockResolvedValue({
    data: { user: { id: USER_ID }, session: { access_token: 'x' } },
    error: null,
  });
  authClient.signOut.mockReset().mockResolvedValue({ error: null });
  authClient.getUser.mockReset().mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  loadIdentity.mockReset().mockResolvedValue({ active: true, roles: ['restaurateur'] });
  auditLog.mockReset().mockResolvedValue(true);
  holdMinimumDuration.mockReset().mockResolvedValue(undefined);
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

afterEach(() => {
  // Quel que soit le test : aucune adresse e-mail, aucun mot de passe dans les journaux du serveur ni dans l'audit.
  const text = JSON.stringify({ logged, audit: auditLog.mock.calls });
  for (const secret of [EMAIL, PASSWORD, 'awa@', 'exemple.test']) {
    expect(text, `les journaux ou l’audit contiennent « ${secret} »`).not.toContain(secret);
  }
  setLogSink();
});

describe('signInAction : connexion réussie', () => {
  it('ouvre la session, crée le suivi d’activité et renvoie le tableau de bord de la langue', async () => {
    const before = Date.now();
    const result = await signInAction(validInput);

    expect(result).toEqual({ ok: true, data: { status: 'signed_in', redirectTo: '/fr/dashboard' } });
    expect(authClient.signInWithPassword).toHaveBeenCalledOnce();
    expect(authClient.signInWithPassword).toHaveBeenCalledWith({ email: EMAIL, password: PASSWORD });

    const activity = decodeActivity(cookieJar.get(SESSION_ACTIVITY_COOKIE), HMAC_KEY);
    expect(activity).toMatchObject({ userId: USER_ID, idleLimitSeconds: RESTAURATEUR_IDLE_SECONDS });
    expect(activity?.startedAt).toBeGreaterThanOrEqual(before);
    expect(lastCookieOptions).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });

  it('F8 : une connexion réussie n’est jamais ralentie (la retenue ne vise que les échecs d’identifiants)', async () => {
    await signInAction(validInput);

    expect(holdMinimumDuration).not.toHaveBeenCalled();
  });

  it('normalise l’adresse e-mail avant l’envoi (minuscules, sans espaces)', async () => {
    await signInAction({ ...validInput, email: '  AWA@Exemple.TEST ' });

    expect((authClient.signInWithPassword.mock.calls[0]?.[0] as { email: string }).email).toBe(EMAIL);
  });

  it('un administrateur a une limite d’inactivité de 30 minutes, consignée dans le cookie', async () => {
    loadIdentity.mockResolvedValue({ active: true, roles: ['admin'] });

    await signInAction(validInput);

    expect(decodeActivity(cookieJar.get(SESSION_ACTIVITY_COOKIE), HMAC_KEY)).toMatchObject({
      idleLimitSeconds: ADMIN_IDLE_SECONDS,
    });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ actorRole: 'admin' }));
  });

  it('consigne la connexion dans l’audit : acteur, rôle, requête, adresse IP condensée, rien de personnel', async () => {
    await signInAction(validInput);

    expect(auditLog).toHaveBeenCalledWith({
      action: 'user.signed_in',
      resourceType: 'user',
      resourceId: USER_ID,
      outcome: 'success',
      actorId: USER_ID,
      actorRole: 'restaurateur',
      requestId: expect.stringMatching(/^req_/),
      ipHash: 'b'.repeat(64),
    });
  });

  it('une panne de l’audit ne casse pas la connexion', async () => {
    auditLog.mockRejectedValue(new Error('entrée invalide'));

    const result = await signInAction(validInput);

    expect(result).toMatchObject({ ok: true, data: { status: 'signed_in' } });
  });
});

describe('signInAction : adresse de retour (returnTo) et redirection ouverte', () => {
  it.each([
    ['/fr/dashboard/profile', '/fr/dashboard/profile'],
    ['/en/dashboard', '/en/dashboard'],
    ['/fr/admin/utilisateurs', '/fr/admin/utilisateurs'],
  ])('%s est une destination valide : suivie', async (returnTo, expected) => {
    const result = await signInAction({ ...validInput, returnTo });

    expect(result).toEqual({ ok: true, data: { status: 'signed_in', redirectTo: expected } });
  });

  it.each([
    'https://evil.example',
    'https://evil.example/fr/dashboard',
    '//evil.example',
    '/\\evil.example',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '/fr/dashboard/../login',
    '/fr/dashboard?next=//evil.example',
    '/fr/login',
    '/xx/dashboard',
    '',
  ])('%j est refusé : tableau de bord de la langue', async (returnTo) => {
    const result = await signInAction({ ...validInput, returnTo });

    expect(result).toEqual({ ok: true, data: { status: 'signed_in', redirectTo: '/fr/dashboard' } });
  });

  it('la destination par défaut suit la langue de la page', async () => {
    const result = await signInAction({ ...validInput, locale: 'ar' });

    expect(result).toEqual({ ok: true, data: { status: 'signed_in', redirectTo: '/ar/dashboard' } });
  });
});

describe('signInAction : identifiants incorrects (aucune révélation)', () => {
  beforeEach(() => {
    authClient.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(400, 'invalid_credentials'),
    });
  });

  it('mauvais mot de passe : issue « identifiants incorrects », aucune session, aucun cookie', async () => {
    const result = await signInAction(validInput);

    expect(result).toEqual({ ok: true, data: { status: 'invalid_credentials' } });
    expect(cookieJar.size).toBe(0);
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('compte inexistant : EXACTEMENT la même réponse (le service répond la même erreur)', async () => {
    const wrongPassword = await signInAction(validInput);
    const unknownAccount = await signInAction({ ...validInput, email: 'inconnu@exemple.test' });

    expect(unknownAccount).toEqual(wrongPassword);
  });

  it('F8 : l’échec est retenu jusqu’à la durée minimale commune, comptée depuis l’appel au service', async () => {
    const before = Date.now();
    await signInAction(validInput);

    expect(holdMinimumDuration).toHaveBeenCalledOnce();
    const [startedAt, minimumMs] = holdMinimumDuration.mock.calls[0] ?? [];
    expect(minimumMs).toBe(MIN_FAILED_LOGIN_MS);
    expect(startedAt).toBeGreaterThanOrEqual(before);
    expect(startedAt).toBeLessThanOrEqual(Date.now());
  });

  it('F8 : compte inexistant et mauvais mot de passe subissent la MÊME retenue (même minimum)', async () => {
    await signInAction(validInput);
    await signInAction({ ...validInput, email: 'inconnu@exemple.test' });

    expect(holdMinimumDuration).toHaveBeenCalledTimes(2);
    expect(holdMinimumDuration.mock.calls.map((call) => call[1])).toEqual([MIN_FAILED_LOGIN_MS, MIN_FAILED_LOGIN_MS]);
  });

  it('F8 : la réponse n’est renvoyée qu’APRÈS la retenue (elle n’est pas seulement planifiée)', async () => {
    let release: () => void = () => {};
    holdMinimumDuration.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    let settled = false;
    const pending = signInAction(validInput).then((result) => {
      settled = true;
      return result;
    });

    await vi.waitFor(() => expect(holdMinimumDuration).toHaveBeenCalled());
    await Promise.resolve();
    expect(settled).toBe(false);

    release();
    expect(await pending).toEqual({ ok: true, data: { status: 'invalid_credentials' } });
  });

  it('un échec du service d’une autre nature n’est jamais présenté comme « identifiants incorrects »', async () => {
    authClient.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(500, 'unexpected_failure'),
    });

    const result = await signInAction(validInput);

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL', errorId: expect.stringMatching(/^err_/) } });
  });

  it('limite du service d’authentification : « trop de tentatives » avec un délai', async () => {
    authClient.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(429, 'over_request_rate_limit'),
    });

    const result = await signInAction(validInput);

    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED', retryAfterSeconds: 60 } });
  });
});

describe('signInAction : adresse pas encore vérifiée', () => {
  beforeEach(() => {
    authClient.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(400, 'email_not_confirmed'),
    });
  });

  it('propose la vérification : cookie signé de la vérification en cours, renvoi possible tout de suite', async () => {
    const result = await signInAction(validInput);

    expect(result).toEqual({ ok: true, data: { status: 'email_not_confirmed' } });
    const pending = decodePending(cookieJar.get(PENDING_COOKIE_NAME), HMAC_KEY, Date.now());
    expect(pending?.email).toBe(EMAIL);
    // Aucun code n'a été envoyé à l'instant : le renvoi est proposé sans attendre les 60 secondes.
    expect(secondsUntilResend(pending?.sentAt ?? Date.now(), Date.now())).toBe(0);
  });

  it('n’ouvre aucune session : aucun cookie d’activité, aucune connexion consignée', async () => {
    await signInAction(validInput);

    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
    expect(auditLog).not.toHaveBeenCalled();
  });
});

describe('signInAction : compte suspendu', () => {
  it('refusé tout de suite : la session ouverte est révoquée, aucun cookie d’activité', async () => {
    loadIdentity.mockResolvedValue({ active: false, roles: [] });

    const result = await signInAction(validInput);

    expect(result).toEqual({ ok: true, data: { status: 'suspended' } });
    expect(authClient.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
    expect(auditLog).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'user.signed_in' }));
  });
});

describe('signInAction : limitation de débit', () => {
  beforeEach(() => {
    authClient.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(400, 'invalid_credentials'),
    });
  });

  it('les règles : cinq tentatives par quinze minutes par couple, trente par adresse IP', () => {
    expect(RATE_LIMIT_RULES.login).toMatchObject({ limit: 5, windowSeconds: 15 * 60, failureMode: 'closed' });
    expect(RATE_LIMIT_RULES.loginByIp).toMatchObject({ limit: 30, windowSeconds: 15 * 60, failureMode: 'closed' });
  });

  it('la sixième tentative du couple est refusée, avec le délai restant, même avec le BON mot de passe', async () => {
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect(await signInAction(validInput)).toEqual({ ok: true, data: { status: 'invalid_credentials' } });
    }
    authClient.signInWithPassword.mockClear();
    authClient.signInWithPassword.mockResolvedValue({
      data: { user: { id: USER_ID }, session: { access_token: 'x' } },
      error: null,
    });

    const sixth = await signInAction(validInput);

    expect(sixth).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    const retry = (sixth as { error: { retryAfterSeconds: number } }).error.retryAfterSeconds;
    expect(retry).toBeGreaterThan(14 * 60);
    expect(retry).toBeLessThanOrEqual(15 * 60);
    expect(authClient.signInWithPassword).not.toHaveBeenCalled();
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
  });

  it('déblocage après la fenêtre de quinze minutes (horloge simulée)', async () => {
    let now = 1_800_000_000_000;
    limiter = new MemoryRateLimiter(() => now);
    for (let attempt = 1; attempt <= 5; attempt++) await signInAction(validInput);

    expect(await signInAction(validInput)).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });

    now += 14 * MINUTE;
    expect(await signInAction(validInput)).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });

    now += 61_000;
    authClient.signInWithPassword.mockResolvedValue({
      data: { user: { id: USER_ID }, session: { access_token: 'x' } },
      error: null,
    });
    expect(await signInAction(validInput)).toMatchObject({ ok: true, data: { status: 'signed_in' } });
  });

  it('le compte d’une autre personne n’est pas bloqué par les essais sur la première adresse', async () => {
    for (let attempt = 1; attempt <= 6; attempt++) await signInAction(validInput);

    const other = await signInAction({ ...validInput, email: 'moussa@exemple.test' });

    expect(other).toEqual({ ok: true, data: { status: 'invalid_credentials' } });
  });

  it('le même compte depuis une autre adresse IP n’est pas bloqué (couple adresse + IP)', async () => {
    for (let attempt = 1; attempt <= 6; attempt++) await signInAction(validInput);
    currentIp = '196.200.15.9';

    expect(await signInAction(validInput)).toEqual({ ok: true, data: { status: 'invalid_credentials' } });
  });

  it('la casse et les espaces de l’adresse ne contournent pas la limite', async () => {
    for (let attempt = 1; attempt <= 5; attempt++) await signInAction(validInput);

    const disguised = await signInAction({ ...validInput, email: '  AWA@EXEMPLE.TEST  ' });

    expect(disguised).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
  });

  it('limite par adresse IP seule : la trente et unième tentative (comptes différents) est refusée', async () => {
    for (let attempt = 1; attempt <= 30; attempt++) {
      const result = await signInAction({ ...validInput, email: `compte${attempt}@exemple.test` });
      expect(result, `tentative ${attempt}`).toEqual({ ok: true, data: { status: 'invalid_credentials' } });
    }

    const blocked = await signInAction({ ...validInput, email: 'compte31@exemple.test' });

    expect(blocked).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(authClient.signInWithPassword).toHaveBeenCalledTimes(30);
  });

  it('un limiteur indisponible refuse (repli fermé) : une panne ne profite jamais à la force brute', async () => {
    limiter = { consume: vi.fn().mockRejectedValue(new Error('Redis injoignable')) };

    const result = await signInAction(validInput);

    expect(result).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    expect(authClient.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe('signInAction : audit des échecs répétés', () => {
  beforeEach(() => {
    authClient.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(400, 'invalid_credentials'),
    });
  });

  it('consigne le dernier échec autorisé du couple, une seule fois, sans adresse e-mail en clair', async () => {
    for (let attempt = 1; attempt <= 4; attempt++) await signInAction(validInput);
    expect(auditLog).not.toHaveBeenCalled();

    await signInAction(validInput);
    // Les tentatives suivantes sont bloquées avant le traitement : l'audit ne se remplit pas.
    await signInAction(validInput);
    await signInAction(validInput);

    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith({
      action: 'user.login_failed_repeatedly',
      resourceType: 'user',
      outcome: 'denied',
      requestId: expect.stringMatching(/^req_/),
      ipHash: 'b'.repeat(64),
      after: { subjectHash: expect.stringMatching(/^[0-9a-f]{64}$/) },
    });
  });

  it('l’empreinte du compte visé est la même quelle que soit la casse de l’adresse', async () => {
    for (let attempt = 1; attempt <= 4; attempt++) await signInAction(validInput);
    await signInAction({ ...validInput, email: 'AWA@exemple.test' });

    const entry = auditLog.mock.calls[0]?.[0] as { after: { subjectHash: string } };
    limiter = new MemoryRateLimiter();
    auditLog.mockClear();
    for (let attempt = 1; attempt <= 5; attempt++) await signInAction(validInput);
    const again = auditLog.mock.calls[0]?.[0] as { after: { subjectHash: string } };

    expect(entry.after.subjectHash).toBe(again.after.subjectHash);
  });
});

describe('signInAction : validation et origine', () => {
  it.each([
    ['adresse invalide', { ...validInput, email: 'pas-une-adresse' }],
    ['adresse vide', { ...validInput, email: '' }],
    ['mot de passe vide', { ...validInput, password: '' }],
    ['mot de passe énorme', { ...validInput, password: 'a'.repeat(257) }],
    ['langue inconnue', { ...validInput, locale: 'xx' }],
    ['langue absente', { email: EMAIL, password: PASSWORD }],
    ['champ inconnu (rôle)', { ...validInput, role: 'superadmin' }],
    ['returnTo énorme', { ...validInput, returnTo: `/fr/dashboard/${'a'.repeat(300)}` }],
    ['saisie qui n’est pas un objet', 'awa'],
  ])('%s : refus de validation, le service n’est pas appelé', async (_label, input) => {
    const result = await signInAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(authClient.signInWithPassword).not.toHaveBeenCalled();
  });

  it('une requête « cross-site » est refusée avant tout traitement', async () => {
    currentFetchSite = 'cross-site';

    const result = await signInAction(validInput);

    expect(result).toMatchObject({ ok: false, error: { code: 'INVALID_ORIGIN' } });
    expect(authClient.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe('signOutAction', () => {
  beforeEach(() => {
    cookieJar.set('sb-abcdef-auth-token', 'jeton');
    cookieJar.set('sb-abcdef-auth-token.0', 'morceau-0');
    cookieJar.set('sb-abcdef-auth-token.1', 'morceau-1');
    cookieJar.set(SESSION_ACTIVITY_COOKIE, 'activite');
    cookieJar.set('NEXT_LOCALE', 'fr');
    cookieJar.set(PENDING_COOKIE_NAME, 'verification');
  });

  it('révoque la session de CE navigateur et vide les cookies de session et d’activité', async () => {
    const result = await signOutAction({});

    expect(result).toEqual({ ok: true, data: { status: 'signed_out' } });
    expect(authClient.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect([...cookieJar.keys()].sort()).toEqual(['NEXT_LOCALE', PENDING_COOKIE_NAME].sort());
  });

  it('consigne la déconnexion avec l’identifiant du titulaire', async () => {
    await signOutAction({});

    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'user.signed_out', actorId: USER_ID, resourceId: USER_ID }),
    );
  });

  it('service injoignable : le navigateur est déconnecté quand même, l’incident est journalisé', async () => {
    authClient.signOut.mockRejectedValue(new Error(`réseau coupé pour ${EMAIL}`));

    const result = await signOutAction({});

    expect(result).toEqual({ ok: true, data: { status: 'signed_out' } });
    expect(cookieJar.has('sb-abcdef-auth-token')).toBe(false);
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
    expect(logged.some((entry) => entry.event === 'sign_out_revocation_failed')).toBe(true);
  });

  it('session déjà expirée : la déconnexion réussit et vide les cookies, sans audit', async () => {
    authClient.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'session expirée' } });

    const result = await signOutAction({});

    expect(result).toEqual({ ok: true, data: { status: 'signed_out' } });
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('refuse un champ inconnu (schéma strict) et une requête « cross-site »', async () => {
    expect(await signOutAction({ userId: USER_ID })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });

    currentFetchSite = 'cross-site';
    expect(await signOutAction({})).toMatchObject({ ok: false, error: { code: 'INVALID_ORIGIN' } });
    expect(authClient.signOut).not.toHaveBeenCalled();
  });
});
