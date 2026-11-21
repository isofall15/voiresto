import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogSink, type LogEntry } from '@/lib/security/logger';
import { MemoryRateLimiter, type RateLimiter } from '@/lib/security/rate-limit';
import {
  ADMIN_IDLE_SECONDS,
  RESTAURATEUR_IDLE_SECONDS,
  SESSION_ACTIVITY_COOKIE,
  decodeActivity,
} from '@/lib/security/session-activity';
import { OTP_EXPIRY_SECONDS } from '../services/otp';
import {
  PENDING_RESET_COOKIE,
  RESET_VERIFIED_COOKIE,
  decodeVerifiedReset,
  encodePendingReset,
  encodeVerifiedReset,
} from '../services/password-reset-state';

vi.mock('server-only', () => ({}));

const HMAC_KEY = 'essai-cle-hmac-00000000000000000000000';
const OTHER_KEY = 'autre-cle-hmac-0000000000000000000000';
const EMAIL = 'awa@exemple.test';
const PASSWORD = 'Nouveau-2026-mdp';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const ACCESS_TOKEN = 'jeton-acces-essai-0000000000000000';
const REFRESH_TOKEN = 'jeton-rafraichissement-essai';
const MINUTE = 60_000;

let limiter: RateLimiter = new MemoryRateLimiter();
let currentIp = '41.82.10.5';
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
      fetchSite: null,
    }),
  };
});

const cookieJar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
    getAll: () => [...cookieJar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => {
      cookieJar.set(name, value);
    },
    delete: (name: string) => {
      cookieJar.delete(name);
    },
  }),
}));
vi.mock('@/lib/env/server', () => ({ serverEnv: { APP_ENV: 'local', SESSION_MAX_AGE_DAYS: 30 } }));

// Client ÉPHÉMÈRE (sans cookie) : toute la réinitialisation s'y déroule ; l'ordre des appels est enregistré.
const calls: string[] = [];
const statelessAuth = {
  verifyOtp: vi.fn(),
  setSession: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  getSession: vi.fn(),
};
vi.mock('@/lib/supabase/stateless', () => ({
  createStatelessClient: () => ({ auth: statelessAuth }),
}));

// Client serveur (AVEC cookies) : il ne sert qu'à la fin, pour ouvrir la session dans le navigateur.
const browserAuth = { setSession: vi.fn() };
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: browserAuth }) }));

const loadIdentity = vi.fn();
vi.mock('@/lib/security/identity', () => ({ loadIdentity }));

const auditLog = vi.fn<(entry: Record<string, unknown>) => Promise<boolean>>();
vi.mock('@/lib/security/audit', () => ({ auditLog }));

const { verifyResetCodeAction } = await import('../actions/verify-reset-code');
const { resetPasswordAction } = await import('../actions/reset-password');

const authError = (status: number, code: string) => ({
  name: 'AuthApiError',
  status,
  code,
  message: `échec pour ${EMAIL} avec ${PASSWORD}`,
});

/** Pose le cookie « demande en cours » comme le ferait `requestPasswordResetAction`. */
function pendingCookie(sentAt = Date.now(), email = EMAIL, key = HMAC_KEY) {
  cookieJar.set(PENDING_RESET_COOKIE, encodePendingReset({ email, sentAt }, key));
}

/** Pose le cookie « code vérifié » comme le ferait `verifyResetCodeAction` (avec les jetons de la session du code). */
function verifiedCookie(verifiedAt = Date.now(), userId = USER_ID, key = HMAC_KEY) {
  cookieJar.set(
    RESET_VERIFIED_COOKIE,
    encodeVerifiedReset(
      { userId, verifiedAt, accessToken: ACCESS_TOKEN, refreshToken: REFRESH_TOKEN },
      key,
    ),
  );
}

let logged: LogEntry[];

beforeEach(() => {
  limiter = new MemoryRateLimiter();
  currentIp = '41.82.10.5';
  cookieJar.clear();
  calls.length = 0;
  statelessAuth.verifyOtp.mockReset().mockImplementation(async () => {
    calls.push('verifyOtp');
    return {
      data: {
        user: { id: USER_ID },
        session: { access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN },
      },
      error: null,
    };
  });
  statelessAuth.setSession.mockReset().mockImplementation(async () => {
    calls.push('setSession');
    return {
      data: {
        user: { id: USER_ID },
        session: { access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN },
      },
      error: null,
    };
  });
  statelessAuth.updateUser.mockReset().mockImplementation(async () => {
    calls.push('updateUser');
    return { data: { user: { id: USER_ID } }, error: null };
  });
  statelessAuth.signOut.mockReset().mockImplementation(async (options?: { scope?: string }) => {
    calls.push(`signOut:${options?.scope}`);
    return { error: null };
  });
  statelessAuth.getSession.mockReset().mockImplementation(async () => {
    calls.push('getSession');
    return {
      data: { session: { access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN } },
      error: null,
    };
  });
  browserAuth.setSession.mockReset().mockImplementation(async () => {
    calls.push('browser:setSession');
    return { data: {}, error: null };
  });
  loadIdentity.mockReset().mockResolvedValue({ active: true, roles: ['restaurateur'] });
  auditLog.mockReset().mockResolvedValue(true);
  logged = [];
  setLogSink((_level, line) => logged.push(JSON.parse(line) as LogEntry));
});

afterEach(() => {
  // Quel que soit le test : ni adresse e-mail, ni mot de passe, ni code, ni jeton dans les journaux du serveur ni dans l'audit.
  const text = JSON.stringify({ logged, audit: auditLog.mock.calls });
  for (const secret of [
    EMAIL,
    PASSWORD,
    'awa@',
    'exemple.test',
    '123456',
    ACCESS_TOKEN,
    REFRESH_TOKEN,
  ]) {
    expect(text, `les journaux ou l’audit contiennent « ${secret} »`).not.toContain(secret);
  }
  setLogSink();
});

/** Noms des cookies de session de Supabase présents dans la requête (« sb-…-auth-token »). */
const sessionCookieNames = () => [...cookieJar.keys()].filter((name) => /^sb-/.test(name));

describe('verifyResetCodeAction : vérification du code', () => {
  it('code valable : l’adresse vient du COOKIE signé, le code est vérifié comme « recovery », le cookie « code vérifié » est posé avec les jetons de la session du code', async () => {
    pendingCookie();

    const result = await verifyResetCodeAction({ code: '123456' });

    expect(result).toEqual({ ok: true, data: { status: 'verified' } });
    expect(statelessAuth.verifyOtp).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      token: '123456',
      type: 'recovery',
    });
    expect(decodeVerifiedReset(cookieJar.get(RESET_VERIFIED_COOKIE), HMAC_KEY)).toMatchObject({
      userId: USER_ID,
      accessToken: ACCESS_TOKEN,
      refreshToken: REFRESH_TOKEN,
    });
    // La demande est terminée : le cookie de la demande est retiré.
    expect(cookieJar.has(PENDING_RESET_COOKIE)).toBe(false);
  });

  it('n’ouvre AUCUNE session dans le navigateur : ni cookie de Supabase, ni suivi d’activité (le proxy fermerait cette session au premier préchargement d’un lien)', async () => {
    pendingCookie();

    await verifyResetCodeAction({ code: '123456' });

    expect(sessionCookieNames()).toEqual([]);
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
    expect(browserAuth.setSession).not.toHaveBeenCalled();
  });

  it('l’adresse ne vient jamais du navigateur : un champ « email » dans l’entrée est refusé', async () => {
    pendingCookie();

    const result = await verifyResetCodeAction({ code: '123456', email: 'victime@exemple.test' });

    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(statelessAuth.verifyOtp).not.toHaveBeenCalled();
  });

  it('un code qui n’a pas six chiffres est refusé avant tout appel', async () => {
    pendingCookie();

    for (const code of ['12345', '1234567', 'abcdef', '12 456']) {
      expect(await verifyResetCodeAction({ code })).toMatchObject({
        ok: false,
        error: { code: 'VALIDATION' },
      });
    }
    expect(statelessAuth.verifyOtp).not.toHaveBeenCalled();
  });

  it('aucune demande en cours (cookie absent) : « no_pending », aucun appel au service', async () => {
    const result = await verifyResetCodeAction({ code: '123456' });

    expect(result).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(statelessAuth.verifyOtp).not.toHaveBeenCalled();
  });

  it('cookie falsifié, signé avec une autre clé, ou périmé : « no_pending »', async () => {
    pendingCookie(Date.now(), EMAIL, OTHER_KEY);
    expect(await verifyResetCodeAction({ code: '123456' })).toEqual({
      ok: true,
      data: { status: 'no_pending' },
    });

    cookieJar.set(PENDING_RESET_COOKIE, 'abc.def');
    expect(await verifyResetCodeAction({ code: '123456' })).toEqual({
      ok: true,
      data: { status: 'no_pending' },
    });

    pendingCookie(Date.now() - 61 * MINUTE);
    expect(await verifyResetCodeAction({ code: '123456' })).toEqual({
      ok: true,
      data: { status: 'no_pending' },
    });
    expect(statelessAuth.verifyOtp).not.toHaveBeenCalled();
  });

  it('code incorrect (ou déjà utilisé) : « invalid_code », aucun cookie « code vérifié », la demande reste en cours', async () => {
    pendingCookie();
    statelessAuth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(403, 'otp_expired'),
    });

    const result = await verifyResetCodeAction({ code: '000000' });

    expect(result).toEqual({ ok: true, data: { status: 'invalid_code' } });
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
    expect(cookieJar.has(PENDING_RESET_COOKIE)).toBe(true);
  });

  it('code de plus de dix minutes : « expired_code » (le service répond la même erreur, l’heure de la demande les distingue)', async () => {
    pendingCookie(Date.now() - (OTP_EXPIRY_SECONDS + 5) * 1000);
    statelessAuth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(403, 'otp_expired'),
    });

    expect(await verifyResetCodeAction({ code: '123456' })).toEqual({
      ok: true,
      data: { status: 'expired_code' },
    });
  });

  it('cinq essais par adresse : le sixième est refusé MÊME AVEC LE BON code, avec le temps d’attente', async () => {
    pendingCookie();
    const good = statelessAuth.verifyOtp.getMockImplementation()!;
    statelessAuth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(403, 'otp_expired'),
    });
    for (let i = 0; i < 5; i++) await verifyResetCodeAction({ code: '000000' });
    statelessAuth.verifyOtp.mockClear();
    statelessAuth.verifyOtp.mockImplementation(good);

    const sixth = await verifyResetCodeAction({ code: '123456' });

    expect(sixth).toMatchObject({ ok: false, error: { code: 'RATE_LIMITED' } });
    if (!sixth.ok) expect(sixth.error.retryAfterSeconds).toBeGreaterThan(0);
    expect(statelessAuth.verifyOtp).not.toHaveBeenCalled();
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
  });

  it('la limite par adresse ne dépend pas de l’adresse IP (attaque distribuée)', async () => {
    pendingCookie();
    statelessAuth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(403, 'otp_expired'),
    });
    for (let i = 0; i < 5; i++) {
      currentIp = `41.82.10.${20 + i}`;
      await verifyResetCodeAction({ code: '000000' });
    }
    currentIp = '196.200.7.7';

    expect(await verifyResetCodeAction({ code: '123456' })).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED' },
    });
  });

  it('compte suspendu : « suspended », la session ouverte par le code est révoquée, aucun cookie « code vérifié »', async () => {
    pendingCookie();
    loadIdentity.mockResolvedValue({ active: false, roles: [] });

    const result = await verifyResetCodeAction({ code: '123456' });

    expect(result).toEqual({ ok: true, data: { status: 'suspended' } });
    expect(statelessAuth.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' });
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
    expect(cookieJar.has(PENDING_RESET_COOKIE)).toBe(false);
  });

  it('erreur inattendue du service : réponse générique sans détail (ni adresse, ni code)', async () => {
    pendingCookie();
    statelessAuth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(500, 'unexpected_failure'),
    });

    const result = await verifyResetCodeAction({ code: '123456' });

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain(EMAIL);
  });

  it('limite du service d’authentification : « trop de tentatives » avec une attente, jamais un détail', async () => {
    pendingCookie();
    statelessAuth.verifyOtp.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(429, 'over_request_rate_limit'),
    });

    expect(await verifyResetCodeAction({ code: '123456' })).toMatchObject({
      ok: false,
      error: { code: 'RATE_LIMITED', retryAfterSeconds: 60 },
    });
  });
});

describe('resetPasswordAction : choix du nouveau mot de passe', () => {
  const input = { password: PASSWORD, confirmPassword: PASSWORD };

  it('réussite : session du code rejouée sans cookie, mot de passe changé, autres sessions révoquées, PUIS session ouverte dans le navigateur avec le suivi d’activité', async () => {
    verifiedCookie();

    const before = Date.now();
    const result = await resetPasswordAction(input);

    expect(result).toEqual({ ok: true, data: { status: 'reset', userId: USER_ID } });
    expect(statelessAuth.setSession).toHaveBeenCalledExactlyOnceWith({
      access_token: ACCESS_TOKEN,
      refresh_token: REFRESH_TOKEN,
    });
    expect(statelessAuth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: PASSWORD });
    // Ordre : session du code, changement du mot de passe, révocation des AUTRES sessions, puis le navigateur reçoit sa session.
    expect(calls).toEqual([
      'setSession',
      'updateUser',
      'signOut:others',
      'getSession',
      'browser:setSession',
    ]);
    expect(browserAuth.setSession).toHaveBeenCalledExactlyOnceWith({
      access_token: ACCESS_TOKEN,
      refresh_token: REFRESH_TOKEN,
    });
    const activity = decodeActivity(cookieJar.get(SESSION_ACTIVITY_COOKIE), HMAC_KEY);
    expect(activity).toMatchObject({
      userId: USER_ID,
      idleLimitSeconds: RESTAURATEUR_IDLE_SECONDS,
    });
    expect(activity?.startedAt).toBeGreaterThanOrEqual(before);
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
  });

  it('un administrateur reçoit la limite d’inactivité de 30 minutes', async () => {
    verifiedCookie();
    loadIdentity.mockResolvedValue({ active: true, roles: ['admin'] });

    await resetPasswordAction(input);

    expect(decodeActivity(cookieJar.get(SESSION_ACTIVITY_COOKIE), HMAC_KEY)).toMatchObject({
      idleLimitSeconds: ADMIN_IDLE_SECONDS,
    });
  });

  it('le navigateur reçoit la session telle que le service la tient après le changement (jetons éventuellement renouvelés)', async () => {
    verifiedCookie();
    statelessAuth.getSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'nouveau-jeton-acces-0000000000',
          refresh_token: 'nouveau-jeton-rafraichissement',
        },
      },
      error: null,
    });

    await resetPasswordAction(input);

    expect(browserAuth.setSession).toHaveBeenCalledWith({
      access_token: 'nouveau-jeton-acces-0000000000',
      refresh_token: 'nouveau-jeton-rafraichissement',
    });
  });

  it('écrit l’événement « user.password_reset » dans l’audit, avec l’identifiant du compte, sans mot de passe, adresse ni jeton', async () => {
    verifiedCookie();

    await resetPasswordAction(input);

    expect(auditLog).toHaveBeenCalledOnce();
    expect(auditLog.mock.calls[0]?.[0]).toMatchObject({
      action: 'user.password_reset',
      resourceType: 'user',
      resourceId: USER_ID,
      outcome: 'success',
    });
  });

  it('SANS cookie « code vérifié », rien n’est modifié : un utilisateur connecté ne change pas son mot de passe par ici sans l’ancien', async () => {
    const result = await resetPasswordAction(input);

    expect(result).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(statelessAuth.setSession).not.toHaveBeenCalled();
    expect(statelessAuth.updateUser).not.toHaveBeenCalled();
    expect(browserAuth.setSession).not.toHaveBeenCalled();
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
  });

  it('cookie signé avec une autre clé, falsifié ou périmé (plus de dix minutes) : « no_pending », rien n’est modifié', async () => {
    verifiedCookie(Date.now(), USER_ID, OTHER_KEY);
    expect(await resetPasswordAction(input)).toEqual({ ok: true, data: { status: 'no_pending' } });

    cookieJar.set(RESET_VERIFIED_COOKIE, 'abc.def');
    expect(await resetPasswordAction(input)).toEqual({ ok: true, data: { status: 'no_pending' } });

    verifiedCookie(Date.now() - (OTP_EXPIRY_SECONDS + 5) * 1000);
    expect(await resetPasswordAction(input)).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(statelessAuth.updateUser).not.toHaveBeenCalled();
  });

  it('le cookie « demande en cours » n’ouvre pas cette étape : seul le cookie « code vérifié » le fait', async () => {
    pendingCookie();

    expect(await resetPasswordAction(input)).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(statelessAuth.updateUser).not.toHaveBeenCalled();
  });

  it('la session du code appartient à un autre compte que celui du cookie : « no_pending », cookie retiré, rien n’est modifié', async () => {
    verifiedCookie(Date.now(), USER_ID);
    statelessAuth.setSession.mockResolvedValue({
      data: {
        user: { id: OTHER_USER_ID },
        session: { access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN },
      },
      error: null,
    });

    const result = await resetPasswordAction(input);

    expect(result).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(statelessAuth.updateUser).not.toHaveBeenCalled();
    expect(browserAuth.setSession).not.toHaveBeenCalled();
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
  });

  it('session du code révoquée ou expirée (le service la refuse) : « no_pending », cookie retiré, rien n’est modifié', async () => {
    verifiedCookie();
    statelessAuth.setSession.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(403, 'session_not_found'),
    });

    expect(await resetPasswordAction(input)).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(statelessAuth.updateUser).not.toHaveBeenCalled();
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
  });

  it('mot de passe trop faible (refusé par le service) : erreur de champ « too_weak », le code reste valable, AUCUN cookie de session posé ni session révoquée', async () => {
    verifiedCookie();
    statelessAuth.updateUser.mockResolvedValue({
      data: { user: null },
      error: authError(422, 'weak_password'),
    });

    const result = await resetPasswordAction(input);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { password: ['too_weak'] } },
    });
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(true);
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
    expect(sessionCookieNames()).toEqual([]);
    expect(browserAuth.setSession).not.toHaveBeenCalled();
    expect(statelessAuth.signOut).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('mot de passe identique à l’ancien : erreur de champ « same_as_current », le code reste valable', async () => {
    verifiedCookie();
    statelessAuth.updateUser.mockResolvedValue({
      data: { user: null },
      error: authError(422, 'same_password'),
    });

    const result = await resetPasswordAction(input);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { password: ['same_as_current'] } },
    });
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(true);
  });

  it('confirmation différente, mot de passe qui ne respecte pas la règle, champ inconnu : refus par le schéma, aucun appel', async () => {
    verifiedCookie();

    const mismatch = await resetPasswordAction({
      password: PASSWORD,
      confirmPassword: 'Autre-2026-mdp',
    });
    const weak = await resetPasswordAction({ password: 'court', confirmPassword: 'court' });
    const extra = await resetPasswordAction({ ...input, userId: OTHER_USER_ID });

    expect(mismatch).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION', fieldErrors: { confirmPassword: ['mismatch'] } },
    });
    expect(weak).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(extra).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(statelessAuth.setSession).not.toHaveBeenCalled();
    expect(statelessAuth.updateUser).not.toHaveBeenCalled();
  });

  it('compte suspendu depuis le code : « suspended », session révoquée, mot de passe NON changé, cookie retiré', async () => {
    verifiedCookie();
    loadIdentity.mockResolvedValue({ active: false, roles: [] });

    const result = await resetPasswordAction(input);

    expect(result).toEqual({ ok: true, data: { status: 'suspended' } });
    expect(statelessAuth.updateUser).not.toHaveBeenCalled();
    expect(statelessAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
    expect(browserAuth.setSession).not.toHaveBeenCalled();
  });

  it('la révocation des autres sessions est retentée ; son échec persistant est journalisé (error) sans annuler le changement', async () => {
    verifiedCookie();
    statelessAuth.signOut.mockImplementation(async (options?: { scope?: string }) => {
      calls.push(`signOut:${options?.scope}`);
      return { error: authError(500, 'unexpected_failure') };
    });

    const result = await resetPasswordAction(input);

    expect(result).toEqual({ ok: true, data: { status: 'reset', userId: USER_ID } });
    expect(calls.filter((call) => call === 'signOut:others')).toHaveLength(3);
    expect(logged.find((entry) => entry.event === 'session_revocation_failed')).toMatchObject({
      level: 'error',
    });
    // Le mot de passe est changé : la session s'ouvre, le cookie est retiré.
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(true);
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
  });

  it('un échec passager de la révocation est rattrapé par le nouvel essai', async () => {
    verifiedCookie();
    let attempts = 0;
    statelessAuth.signOut.mockImplementation(async (options?: { scope?: string }) => {
      calls.push(`signOut:${options?.scope}`);
      attempts += 1;
      return { error: attempts === 1 ? authError(500, 'unexpected_failure') : null };
    });

    await resetPasswordAction(input);

    expect(calls.filter((call) => call === 'signOut:others')).toHaveLength(2);
    expect(logged.some((entry) => entry.event === 'session_revocation_failed')).toBe(false);
  });

  it('le cookie « code vérifié » est à usage unique : après la réussite, un second envoi est refusé', async () => {
    verifiedCookie();

    await resetPasswordAction(input);
    statelessAuth.updateUser.mockClear();
    const again = await resetPasswordAction(input);

    expect(again).toEqual({ ok: true, data: { status: 'no_pending' } });
    expect(statelessAuth.updateUser).not.toHaveBeenCalled();
  });

  it('le navigateur ne peut pas ouvrir la session : le mot de passe est changé, le cookie retiré, réponse générique (il se connectera avec le nouveau mot de passe)', async () => {
    verifiedCookie();
    browserAuth.setSession.mockResolvedValue({
      data: {},
      error: authError(500, 'unexpected_failure'),
    });

    const result = await resetPasswordAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(cookieJar.has(RESET_VERIFIED_COOKIE)).toBe(false);
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
  });

  it('erreur inattendue du service pendant le changement : réponse générique, rien n’est ouvert', async () => {
    verifiedCookie();
    statelessAuth.updateUser.mockResolvedValue({
      data: { user: null },
      error: authError(500, 'unexpected_failure'),
    });

    const result = await resetPasswordAction(input);

    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toContain(PASSWORD);
    expect(cookieJar.has(SESSION_ACTIVITY_COOKIE)).toBe(false);
    expect(browserAuth.setSession).not.toHaveBeenCalled();
  });
});
